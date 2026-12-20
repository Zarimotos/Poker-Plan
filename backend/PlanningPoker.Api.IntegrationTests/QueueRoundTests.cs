using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PlanningPoker.Api.Data;
using static PlanningPoker.Api.IntegrationTests.ApiClient;

namespace PlanningPoker.Api.IntegrationTests;

public class QueueRoundTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    private static long Revision(JsonElement response) => response.GetProperty("revision").GetInt64();
    private static Guid Current(JsonElement snapshot) => snapshot.GetProperty("currentTask").GetProperty("id").GetGuid();

    [Fact]
    public async Task ReorderAndSkip_PreserveCurrentVoteUntilSkipAndStartFreshOnReturn()
    {
        using var owner = await Login(factory);
        var session = await CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        await CsvImportTests.Import(owner, session, "ID,Title,SP\nA,First,\nB,Second,\nC,Third,");
        using var guest = await Join(factory, owner, session);
        await ReadSuccess(owner.PostAsync(path + "/start", null));
        var state = await guest.GetFromJsonAsync<JsonElement>(path + "/state");
        var first = Current(state);
        var second = state.GetProperty("tasks")[1].GetProperty("id").GetGuid();
        var third = state.GetProperty("tasks")[2].GetProperty("id").GetGuid();
        var opened = await ReadSuccess(owner.PostAsJsonAsync(path + "/rounds", new { taskId = first }));
        var roundId = opened.GetProperty("roundId").GetGuid();
        var round = path + $"/rounds/{roundId}";
        var vote = await ReadSuccess(guest.PutAsJsonAsync(round + "/vote", new { storyPoints = 8 }));
        var order = path + "/tasks/order";
        var skip = path + $"/tasks/{first}/skip";
        var expectedRevision = Revision(vote);
        foreach (var invalid in new[] { new[] { second, second }, new[] { first, second }, new[] { third }, new[] { second, Guid.NewGuid() } })
            await AssertError(owner.PutAsJsonAsync(order, new { taskIds = invalid, expectedRevision }),
                HttpStatusCode.Conflict, "INVALID_TASK_ORDER");

        var reorder = new { taskIds = new[] { third, second }, expectedRevision };
        var changed = await ReadSuccess(owner.PutAsJsonAsync(order, reorder));
        await AssertError(owner.PutAsJsonAsync(order, reorder), HttpStatusCode.Conflict, "STALE_REVISION");
        await AssertError(owner.PostAsJsonAsync(skip, new { expectedRevision }), HttpStatusCode.Conflict, "STALE_REVISION");
        var beforeSkip = await guest.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(Revision(changed), Revision(beforeSkip));
        Assert.Equal(first, Current(beforeSkip));
        Assert.Equal(8, beforeSkip.GetProperty("round").GetProperty("ownVote").GetDecimal());
        var skipped = await ReadSuccess(owner.PostAsJsonAsync(skip, new { expectedRevision = Revision(changed) }));
        Assert.Equal(third, skipped.GetProperty("nextTaskId").GetGuid());

        using var scope = factory.Services.CreateScope();
        var connection = scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.GetConnectionString();
        await using var restarted = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:DefaultConnection", connection);
        });
        using var reconnected = restarted.CreateClient();
        reconnected.DefaultRequestHeaders.Authorization = guest.DefaultRequestHeaders.Authorization;
        var restored = await reconnected.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(Revision(skipped), Revision(restored));
        Assert.Equal(third, Current(restored));
        Assert.Equal(new[] { "C", "B", "A" }, restored.GetProperty("tasks").EnumerateArray()
            .Select(task => task.GetProperty("externalId").GetString()));
        Assert.True(restored.GetProperty("tasks")[2].GetProperty("wasSkipped").GetBoolean());
        Assert.Equal(0, restored.GetProperty("progress").GetProperty("estimatedTasks").GetInt32());
        Assert.Equal(JsonValueKind.Null, restored.GetProperty("round").ValueKind);
        Assert.Equal(JsonValueKind.Null, restored.GetProperty("lastCompletedRound").ValueKind);
        Assert.All(restored.GetProperty("participants").EnumerateArray(), p => Assert.False(p.GetProperty("hasVoted").GetBoolean()));
        await AssertError(guest.PutAsJsonAsync(round + "/vote", new { storyPoints = 8 }), HttpStatusCode.Conflict, "ROUND_CHANGED");
        await AssertError(owner.PostAsync(round + "/reveal", null), HttpStatusCode.Conflict, "ROUND_CHANGED");

        var thirdResult = await ReadSuccess(owner.PostAsJsonAsync(path + $"/tasks/{third}/estimate", new { storyPoints = 2 }));
        var returned = await ReadSuccess(owner.PostAsJsonAsync(path + $"/tasks/{second}/skip",
            new { expectedRevision = Revision(thirdResult) }));
        Assert.Equal(first, returned.GetProperty("nextTaskId").GetGuid());
        await AssertError(owner.PostAsJsonAsync(path + "/rounds", new { taskId = first, expectedRevision }),
            HttpStatusCode.Conflict, "STALE_REVISION");
        await AssertError(owner.PostAsJsonAsync(path + $"/tasks/{first}/estimate", new { storyPoints = 5 }),
            HttpStatusCode.BadRequest, "REVISION_REQUIRED");
        var reopened = await ReadSuccess(owner.PostAsJsonAsync(path + "/rounds",
            new { taskId = first, expectedRevision = Revision(returned) }));
        var newId = reopened.GetProperty("roundId").GetGuid();
        Assert.NotEqual(roundId, newId);
        var fresh = await guest.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(JsonValueKind.Null, fresh.GetProperty("round").GetProperty("ownVote").ValueKind);
        await AssertError(owner.PostAsJsonAsync(round + "/finalize", new { storyPoints = 8 }),
            HttpStatusCode.Conflict, "ROUND_CHANGED");
        var newRound = path + $"/rounds/{newId}";
        await AssertError(owner.PostAsync(newRound + "/reveal", null), HttpStatusCode.Conflict, "NO_VOTES");
        await ReadSuccess(guest.PutAsJsonAsync(newRound + "/vote", new { storyPoints = 0 }));
        await ReadSuccess(owner.PostAsync(newRound + "/reveal", null));
        var finalized = await ReadSuccess(owner.PostAsJsonAsync(newRound + "/finalize", new { storyPoints = 3 }));
        var last = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(second, Current(last));
        Assert.False(last.GetProperty("queue").GetProperty("canSkip").GetBoolean());
        Assert.Equal(newId, last.GetProperty("lastCompletedRound").GetProperty("id").GetGuid());
        await AssertError(owner.PostAsJsonAsync(path + $"/tasks/{second}/skip", new { expectedRevision = Revision(finalized) }),
            HttpStatusCode.Conflict, "LAST_PENDING_TASK");
        await ReadSuccess(owner.PostAsJsonAsync(path + $"/tasks/{second}/estimate",
            new { storyPoints = 5, expectedRevision = Revision(finalized) }));
        await ReadSuccess(owner.PostAsync(path + "/complete", null));
        var summary = await guest.GetFromJsonAsync<JsonElement>(path + "/summary");
        Assert.Equal(10, summary.GetProperty("totalStoryPoints").GetDecimal());
        var csv = await owner.GetStringAsync(path + "/csv/export");
        Assert.Equal("\"ID\",\"Title\",\"SP\"\r\n\"A\",\"First\",\"3\"\r\n\"B\",\"Second\",\"5\"\r\n\"C\",\"Third\",\"2\"\r\n", csv);
    }

    [Fact]
    public async Task GuestAndOtherHostCannotChangeQueue_AndCompletedSessionIsImmutable()
    {
        using var owner = await Login(factory);
        using var other = await Login(factory);
        var session = await CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        await CsvImportTests.Import(owner, session);
        using var guest = await Join(factory, owner, session);
        await ReadSuccess(owner.PostAsync(path + "/start", null));
        var state = await guest.GetFromJsonAsync<JsonElement>(path + "/state");
        var queue = state.GetProperty("queue");
        Assert.False(queue.GetProperty("canAddTask").GetBoolean());
        Assert.False(queue.GetProperty("canSkip").GetBoolean());
        var first = Current(state);
        var second = state.GetProperty("tasks")[1].GetProperty("id").GetGuid();

        async Task Denied(HttpClient client, HttpStatusCode code)
        {
            var revision = Revision(state);
            using var add = await client.PostAsJsonAsync(path + "/tasks", new { fields = Array.Empty<object>() });
            using var reorder = await client.PutAsJsonAsync(path + "/tasks/order",
                new { expectedRevision = revision, taskIds = new[] { second, first } });
            using var skip = await client.PostAsJsonAsync(path + $"/tasks/{first}/skip", new { expectedRevision = revision });
            Assert.Equal(code, add.StatusCode);
            Assert.Equal(code, reorder.StatusCode);
            Assert.Equal(code, skip.StatusCode);
        }

        await Denied(guest, HttpStatusCode.Forbidden);
        await Denied(other, HttpStatusCode.Forbidden);
        Assert.Equal(Revision(state), Revision(await owner.GetFromJsonAsync<JsonElement>(path + "/state")));
        await ReadSuccess(owner.PostAsJsonAsync(path + $"/tasks/{first}/estimate", new { storyPoints = 1 }));
        await ReadSuccess(owner.PostAsJsonAsync(path + $"/tasks/{second}/estimate", new { storyPoints = 2 }));
        var completed = await ReadSuccess(owner.PostAsync(path + "/complete", null));
        await Denied(owner, HttpStatusCode.Conflict);
        var final = await guest.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(Revision(completed), Revision(final));
        Assert.Equal(2, final.GetProperty("progress").GetProperty("estimatedTasks").GetInt32());
    }

    [Fact]
    public async Task ConcurrentSkipAndFinalize_OnlyOneCommandChangesTheRound()
    {
        using var owner = await Login(factory);
        var session = await CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        await CsvImportTests.Import(owner, session);
        await ReadSuccess(owner.PostAsync(path + "/start", null));
        var before = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        var taskId = Current(before);
        var opened = await ReadSuccess(owner.PostAsJsonAsync(path + "/rounds", new { taskId }));
        var round = path + "/rounds/" + opened.GetProperty("roundId").GetGuid();
        await ReadSuccess(owner.PutAsJsonAsync(round + "/vote", new { storyPoints = 8 }));
        var revealed = await ReadSuccess(owner.PostAsync(round + "/reveal", null));
        var expectedRevision = Revision(revealed);
        var results = await Task.WhenAll(
            owner.PostAsJsonAsync(path + $"/tasks/{taskId}/skip", new { expectedRevision }),
            owner.PostAsJsonAsync(round + "/finalize", new { storyPoints = 3 }));
        using var skip = results[0];
        using var finalize = results[1];
        Assert.Single(results, response => response.IsSuccessStatusCode);
        Assert.Single(results, response => response.StatusCode == HttpStatusCode.Conflict);
        var after = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(expectedRevision + 1, Revision(after));
        Assert.Equal("B", after.GetProperty("currentTask").GetProperty("externalId").GetString());
        var first = Assert.Single(after.GetProperty("tasks").EnumerateArray(), task => task.GetProperty("id").GetGuid() == taskId);
        Assert.Equal(skip.IsSuccessStatusCode, first.GetProperty("wasSkipped").GetBoolean());
        Assert.Equal(finalize.IsSuccessStatusCode ? 3m : (decimal?)null, first.GetProperty("finalStoryPoints").Deserialize<decimal?>());
        Assert.Equal(finalize.IsSuccessStatusCode ? 1 : 0, after.GetProperty("progress").GetProperty("estimatedTasks").GetInt32());
    }
}
