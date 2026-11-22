using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace PlanningPoker.Api.IntegrationTests;

public class EstimationTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    private static string Path(Guid session) => $"/api/v1/sessions/{session}";

    [Fact]
    public async Task QueueCountsPersistedTasks_AndRejectsForeignTaskAndSpecialCards()
    {
        using var owner = await ApiClient.Login(factory);
        var first = await ApiClient.CreateSession(owner);
        var second = await ApiClient.CreateSession(owner);
        var empty = await owner.GetFromJsonAsync<JsonElement>(Path(first) + "/tasks");
        Assert.Equal(0, empty.GetProperty("totalTasks").GetInt32());
        Assert.Empty(empty.GetProperty("tasks").EnumerateArray());
        await CsvImportTests.Import(owner, first);
        await CsvImportTests.Import(owner, second, "Id,Title,SP\nX,Foreign,");

        var foreign = await owner.GetFromJsonAsync<JsonElement>(Path(second) + "/tasks");
        var foreignId = foreign.GetProperty("tasks")[0].GetProperty("id").GetGuid();
        using var start = await owner.PostAsync(Path(first) + "/start", null);
        start.EnsureSuccessStatusCode();
        var queue = await owner.GetFromJsonAsync<JsonElement>(Path(first) + "/tasks");
        Assert.Equal(2, queue.GetProperty("totalTasks").GetInt32());
        var currentId = queue.GetProperty("tasks")[0].GetProperty("id").GetGuid();
        using var wrongTask = await owner.PostAsJsonAsync(Path(first) + $"/tasks/{foreignId}/estimate", new { storyPoints = 5 });
        Assert.Equal(HttpStatusCode.NotFound, wrongTask.StatusCode);
        foreach (var card in new[] { "?", "Кофе-брейк" })
        {
            using var rejected = await owner.PostAsJsonAsync(Path(first) + $"/tasks/{currentId}/estimate", new { storyPoints = card });
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }
        var current = await owner.GetFromJsonAsync<JsonElement>(Path(first) + "/tasks/current");
        Assert.Equal(currentId, current.GetProperty("task").GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null, current.GetProperty("task").GetProperty("finalStoryPoints").ValueKind);
    }

    [Fact]
    public async Task FullWorkflow_RestoresState_AndKeepsConfirmedResults()
    {
        using var client = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(client);
        await CsvImportTests.Import(client, session);
        var before = await client.GetFromJsonAsync<JsonElement>(Path(session));
        Assert.Equal("TASKS_IMPORTED", before.GetProperty("status").GetString());
        using var start = await client.PostAsync(Path(session) + "/start", null);
        Assert.Equal(HttpStatusCode.OK, start.StatusCode);
        var first = await client.GetFromJsonAsync<JsonElement>(Path(session) + "/tasks/current");
        var firstId = first.GetProperty("task").GetProperty("id").GetGuid();
        using var estimated = await client.PostAsJsonAsync(Path(session) + $"/tasks/{firstId}/estimate", new { storyPoints = 0.5m });
        Assert.Equal(HttpStatusCode.OK, estimated.StatusCode);

        using var reopened = factory.CreateClient();
        reopened.DefaultRequestHeaders.Authorization = client.DefaultRequestHeaders.Authorization;
        var second = await reopened.GetFromJsonAsync<JsonElement>(Path(session) + "/tasks/current");
        var secondId = second.GetProperty("task").GetProperty("id").GetGuid();
        Assert.NotEqual(firstId, secondId);
        using var finished = await reopened.PostAsJsonAsync(Path(session) + $"/tasks/{secondId}/estimate", new { storyPoints = 5 });
        Assert.Equal(HttpStatusCode.OK, finished.StatusCode);
        using var complete = await reopened.PostAsync(Path(session) + "/complete", null);
        Assert.Equal(HttpStatusCode.OK, complete.StatusCode);
        var summary = await reopened.GetFromJsonAsync<JsonElement>(Path(session) + "/summary");
        Assert.Equal("COMPLETED", summary.GetProperty("status").GetString());
        Assert.Equal(5.5m, summary.GetProperty("totalStoryPoints").GetDecimal());
        Assert.Equal(2, summary.GetProperty("estimatedTasks").GetInt32());
        Assert.Equal(JsonValueKind.Null, summary.GetProperty("agreement").ValueKind);
        using var retry = await client.PostAsJsonAsync(Path(session) + $"/tasks/{secondId}/estimate", new { storyPoints = 5 });
        Assert.Equal(HttpStatusCode.OK, retry.StatusCode);
        using var change = await client.PostAsJsonAsync(Path(session) + $"/tasks/{secondId}/estimate", new { storyPoints = 8 });
        Assert.Equal(HttpStatusCode.Conflict, change.StatusCode);
    }

    [Fact]
    public async Task CannotSkipTaskOrUseInvalidPoints_AndReadsDoNotStartSession()
    {
        using var client = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(client);
        await CsvImportTests.Import(client, session);
        var queue = await client.GetFromJsonAsync<JsonElement>(Path(session) + "/tasks");
        var first = queue.GetProperty("tasks")[0].GetProperty("id").GetGuid();
        var second = queue.GetProperty("tasks")[1].GetProperty("id").GetGuid();
        using var before = await client.GetAsync(Path(session) + "/tasks/current");
        Assert.Equal(HttpStatusCode.Conflict, before.StatusCode);
        Assert.Equal("TASKS_IMPORTED", (await client.GetFromJsonAsync<JsonElement>(Path(session))).GetProperty("status").GetString());
        using var start = await client.PostAsync(Path(session) + "/start", null);
        start.EnsureSuccessStatusCode();
        using var skip = await client.PostAsJsonAsync(Path(session) + $"/tasks/{second}/estimate", new { storyPoints = 5 });
        Assert.Equal(HttpStatusCode.Conflict, skip.StatusCode);
        using var invalid = await client.PostAsJsonAsync(Path(session) + $"/tasks/{first}/estimate", new { storyPoints = 7 });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        using var missing = await client.PostAsJsonAsync(Path(session) + $"/tasks/{first}/estimate", new { });
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
        using var earlySummary = await client.GetAsync(Path(session) + "/summary");
        Assert.Equal(HttpStatusCode.OK, earlySummary.StatusCode);
        using var earlyComplete = await client.PostAsync(Path(session) + "/complete", null);
        Assert.Equal(HttpStatusCode.Conflict, earlyComplete.StatusCode);
    }

    [Fact]
    public async Task OtherUser_CannotReadOrMutateWorkflow()
    {
        using var owner = await ApiClient.Login(factory);
        using var other = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(owner);
        var previewId = await CsvImportTests.Import(owner, session);
        foreach (var suffix in new[] { "", "/tasks", "/tasks/current", "/summary" })
        {
            using var response = await other.GetAsync(Path(session) + suffix);
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        }
        using var start = await other.PostAsync(Path(session) + "/start", null);
        Assert.Equal(HttpStatusCode.Forbidden, start.StatusCode);
        using var import = await other.PostAsJsonAsync(Path(session) + "/csv/import", new { previewId });
        Assert.Equal(HttpStatusCode.Forbidden, import.StatusCode);
        using var estimate = await other.PostAsJsonAsync(Path(session) + $"/tasks/{Guid.NewGuid()}/estimate", new { storyPoints = 5 });
        Assert.Equal(HttpStatusCode.Forbidden, estimate.StatusCode);
    }

    [Fact]
    public async Task ConcurrentDifferentEstimates_OnlyOneWins()
    {
        using var client = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(client);
        await CsvImportTests.Import(client, session, "Key,Title,SP\nA,First,old");
        using var start = await client.PostAsync(Path(session) + "/start", null);
        start.EnsureSuccessStatusCode();
        var task = (await client.GetFromJsonAsync<JsonElement>(Path(session) + "/tasks/current")).GetProperty("task").GetProperty("id").GetGuid();
        var responses = await Task.WhenAll(
            client.PostAsJsonAsync(Path(session) + $"/tasks/{task}/estimate", new { storyPoints = 3 }),
            client.PostAsJsonAsync(Path(session) + $"/tasks/{task}/estimate", new { storyPoints = 5 }));
        try
        {
            Assert.Single(responses, response => response.StatusCode == HttpStatusCode.OK);
            Assert.Single(responses, response => response.StatusCode == HttpStatusCode.Conflict);
        }
        finally { foreach (var response in responses) response.Dispose(); }
    }
}
