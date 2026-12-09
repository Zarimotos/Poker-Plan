using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace PlanningPoker.Api.IntegrationTests;

public class PartialSummaryTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    [Fact]
    public async Task SummaryShowsPersistedProgressBeforeExplicitCompletion()
    {
        using var owner = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        var empty = await owner.GetFromJsonAsync<JsonElement>(path + "/summary");
        AssertSummary(empty, "CREATED", 0, 0, 0);
        Assert.Empty(empty.GetProperty("tasks").EnumerateArray());

        await CsvImportTests.Import(owner, session);
        var imported = await owner.GetFromJsonAsync<JsonElement>(path + "/summary");
        AssertSummary(imported, "TASKS_IMPORTED", 2, 0, 0);
        using var start = await owner.PostAsync(path + "/start", null);
        start.EnsureSuccessStatusCode();
        var first = imported.GetProperty("tasks")[0].GetProperty("id").GetGuid();
        await AssertCurrentTask(owner, path, first);
        using var estimate = await owner.PostAsJsonAsync(path + $"/tasks/{first}/estimate", new { storyPoints = 0 });
        estimate.EnsureSuccessStatusCode();

        var partial = await owner.GetFromJsonAsync<JsonElement>(path + "/summary");
        AssertSummary(partial, "IN_PROGRESS", 2, 1, 0);
        Assert.Equal(0, partial.GetProperty("tasks")[0].GetProperty("finalStoryPoints").GetDecimal());
        Assert.Equal(JsonValueKind.Null, partial.GetProperty("tasks")[1].GetProperty("finalStoryPoints").ValueKind);
        Assert.Equal(JsonValueKind.Null, partial.GetProperty("agreement").ValueKind);

        var next = await owner.GetFromJsonAsync<JsonElement>(path + "/tasks/current");
        var second = next.GetProperty("task").GetProperty("id").GetGuid();
        await AssertCurrentTask(owner, path, second);
        Assert.Equal(partial.GetProperty("tasks")[1].GetProperty("id").GetGuid(), second);
        using var last = await owner.PostAsJsonAsync(path + $"/tasks/{second}/estimate", new { storyPoints = 0.5m });
        last.EnsureSuccessStatusCode();
        var ready = await owner.GetFromJsonAsync<JsonElement>(path + "/summary");
        AssertSummary(ready, "IN_PROGRESS", 2, 2, 0.5m);
        using var exhausted = await owner.GetAsync(path + "/tasks/current");
        Assert.Equal(HttpStatusCode.NotFound, exhausted.StatusCode);
        Assert.Equal("NO_PENDING_TASKS",
            (await exhausted.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());

        using var outsider = await ApiClient.Login(factory);
        using var forbidden = await outsider.GetAsync(path + "/summary");
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
    }

    private static async Task AssertCurrentTask(HttpClient client, string path, Guid expected)
    {
        var current = await client.GetFromJsonAsync<JsonElement>(path + "/tasks/current");
        Assert.Equal(expected, current.GetProperty("task").GetProperty("id").GetGuid());
        Assert.Equal("ESTIMATING", current.GetProperty("task").GetProperty("status").GetString());
        foreach (var route in new[] { "/tasks", "/summary" })
        {
            var result = await client.GetFromJsonAsync<JsonElement>(path + route);
            var active = Assert.Single(result.GetProperty("tasks").EnumerateArray(),
                task => task.GetProperty("status").GetString() == "ESTIMATING");
            Assert.Equal(expected, active.GetProperty("id").GetGuid());
        }
    }

    private static void AssertSummary(JsonElement body, string status, int total, int estimated, decimal points)
    {
        Assert.Equal(status, body.GetProperty("status").GetString());
        Assert.Equal(total, body.GetProperty("totalTasks").GetInt32());
        Assert.Equal(estimated, body.GetProperty("estimatedTasks").GetInt32());
        Assert.Equal(points, body.GetProperty("totalStoryPoints").GetDecimal());
    }
}
