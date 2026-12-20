using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Options;
using PlanningPoker.Api.Features.Import;
using static PlanningPoker.Api.IntegrationTests.ApiClient;

namespace PlanningPoker.Api.IntegrationTests;

public class ManagedQueueTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    private static object NewTask(string id, string title, int idIndex = 0, int titleIndex = 1) => new
    {
        fields = new[] { new { columnIndex = idIndex, value = id }, new { columnIndex = titleIndex, value = title } }
    };

    [Fact]
    public async Task StartWithoutImport_ClosesDraftAndSupportsContinuationWithZeroPointEstimate()
    {
        using var owner = await Login(factory);
        var session = await CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        var draft = await CsvImportTests.Upload(owner, session, "ID,Title,SP\nA,Unconfirmed,");
        var previewId = await CsvImportTests.ApplyMapping(owner, session, draft);
        var before = await owner.GetFromJsonAsync<JsonElement>(path + "/tasks");
        Assert.Equal(JsonValueKind.Null, before.GetProperty("template").ValueKind);
        Assert.False(before.GetProperty("queue").GetProperty("canAddTask").GetBoolean());
        await AssertError(owner.PostAsJsonAsync(path + "/tasks", NewTask("A", "First")),
            HttpStatusCode.Conflict, "TEMPLATE_NOT_FIXED");

        using var configured = factory.WithWebHostBuilder(builder => builder.UseSetting("Csv:Delimiter", ";"));
        using var alternate = configured.CreateClient();
        alternate.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;
        var started = await ReadSuccess(alternate.PostAsync(path + "/start", null));
        var retry = await ReadSuccess(owner.PostAsync(path + "/start", null));
        Assert.Equal(started.GetProperty("revision").GetInt64(), retry.GetProperty("revision").GetInt64());
        Assert.Equal("IN_PROGRESS", started.GetProperty("status").GetString());
        await AssertError(owner.GetAsync(path + "/csv/preview"), HttpStatusCode.NotFound, "CSV_DRAFT_NOT_FOUND");
        await AssertError(owner.PostAsJsonAsync(path + "/csv/import", new { previewId }), HttpStatusCode.Conflict, "STALE_PREVIEW");
        await AssertError(owner.PostAsync(path + "/csv/preview", null), HttpStatusCode.Conflict, "ALREADY_IMPORTED");
        await AssertError(owner.GetAsync(path + "/tasks/current"), HttpStatusCode.NotFound, "EMPTY_QUEUE");
        await AssertError(owner.PostAsync(path + "/complete", null), HttpStatusCode.Conflict, "EMPTY_QUEUE");
        var empty = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal("empty", empty.GetProperty("queue").GetProperty("state").GetString());
        Assert.False(empty.GetProperty("queue").GetProperty("canComplete").GetBoolean());
        Assert.True(empty.GetProperty("queue").GetProperty("canAddTask").GetBoolean());
        Assert.Equal(JsonValueKind.Null, empty.GetProperty("currentTask").ValueKind);
        Assert.Equal(JsonValueKind.Null, empty.GetProperty("round").ValueKind);
        Assert.False(empty.GetProperty("canOpenRound").GetBoolean());

        var queue = await owner.GetFromJsonAsync<JsonElement>(path + "/tasks");
        var template = queue.GetProperty("template");
        string[] headers = ["id", "title", "description", "url", "priority", "notes", "tags", "storyPoints"];
        Assert.Equal("standard", template.GetProperty("source").GetString());
        Assert.Equal(headers, template.GetProperty("headers").Deserialize<string[]>());
        Assert.Equal(";", template.GetProperty("delimiter").GetString());
        var values = new[] { "A", "First; \"task\"", "One\nTwo", "https://example.org", "P1", " Note ", "UI; API" };
        var first = await ReadSuccess(owner.PostAsJsonAsync(path + "/tasks", new
        {
            fields = values.Select((value, columnIndex) => new { columnIndex, value })
        }));
        var firstId = first.GetProperty("taskId").GetGuid();
        var current = await owner.GetFromJsonAsync<JsonElement>(path + "/tasks/current");
        Assert.Equal(firstId, current.GetProperty("task").GetProperty("id").GetGuid());
        Assert.Equal(new[] { "UI", "API" }, current.GetProperty("task").GetProperty("tags").Deserialize<string[]>());
        await ReadSuccess(owner.PostAsJsonAsync(path + $"/tasks/{firstId}/estimate", new { storyPoints = 0 }));
        var exhausted = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal("exhausted", exhausted.GetProperty("queue").GetProperty("state").GetString());
        Assert.True(exhausted.GetProperty("queue").GetProperty("canComplete").GetBoolean());
        Assert.True(exhausted.GetProperty("queue").GetProperty("canAddTask").GetBoolean());
        await AssertError(owner.GetAsync(path + "/tasks/current"), HttpStatusCode.NotFound, "NO_PENDING_TASKS");

        var added = await ReadSuccess(owner.PostAsJsonAsync(path + "/tasks", NewTask("B", "Extra")));
        var secondId = added.GetProperty("taskId").GetGuid();
        var resumed = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(secondId, resumed.GetProperty("currentTask").GetProperty("id").GetGuid());
        Assert.Equal(1, resumed.GetProperty("progress").GetProperty("estimatedTasks").GetInt32());
        Assert.False(resumed.GetProperty("queue").GetProperty("canComplete").GetBoolean());
        await AssertError(owner.PostAsync(path + "/complete", null), HttpStatusCode.Conflict, "UNFINISHED_TASKS");
        await ReadSuccess(owner.PostAsJsonAsync(path + $"/tasks/{secondId}/estimate", new { storyPoints = 0.5m }));
        await ReadSuccess(owner.PostAsync(path + "/complete", null));
        await AssertError(owner.PostAsJsonAsync(path + "/tasks", NewTask("C", "Late")), HttpStatusCode.Conflict, "SESSION_COMPLETED");
        var csv = await owner.GetStringAsync(path + "/csv/export");
        var document = new CsvParser(Options.Create(new CsvOptions { Delimiter = ';' })).Parse(csv);
        Assert.Equal(headers, document.Headers);
        Assert.Equal(values.Append("0"), document.Rows[0].Values);
        Assert.Equal(new[] { "B", "Extra", "", "", "", "", "", "0.5" }, document.Rows[1].Values);
    }

    [Fact]
    public async Task ImportedTemplate_RetainsDuplicateHeadersRejectedRowsAndCreationOrderAcrossReordering()
    {
        using var owner = await Login(factory);
        var session = await CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        var upload = await CsvImportTests.Upload(owner, session,
            "Name,Name,,Team,SP,Extra\nFirst,A,raw, API ,9,x\n,B,,bad,8,keep\nAgain,A,,,7,x\nSecond,C,y,UI,5,z");
        ColumnMapping[] mapping = [new(1, "TASK_ID"), new(0, "TITLE"), new(4, "FINAL_SP_TARGET"), new(3, "ATTRIBUTE", "Team")];
        var previewId = await CsvImportTests.ApplyMapping(owner, session, upload, mapping);
        await ReadSuccess(owner.PostAsJsonAsync(path + "/csv/import", new { previewId }));
        var imported = await owner.GetFromJsonAsync<JsonElement>(path + "/tasks");
        var template = imported.GetProperty("template");
        Assert.Equal("import", template.GetProperty("source").GetString());
        Assert.Equal(new[] { "Name", "Name", "", "Team", "SP", "Extra" }, template.GetProperty("headers").Deserialize<string[]>());
        Assert.Equal(1, template.GetProperty("mapping")[0].GetProperty("columnIndex").GetInt32());
        Assert.False(template.TryGetProperty("document", out _));
        Assert.True(imported.GetProperty("queue").GetProperty("canAddTask").GetBoolean());
        Assert.False(imported.GetProperty("queue").GetProperty("canImport").GetBoolean());
        await AssertError(owner.PostAsJsonAsync(path + "/tasks", NewTask(" A ", "Duplicate", 1, 0)),
            HttpStatusCode.Conflict, "DUPLICATE_TASK_ID");
        await AssertError(owner.PostAsync(path + "/csv/preview", null), HttpStatusCode.Conflict, "ALREADY_IMPORTED");
        var extra = await ReadSuccess(owner.PostAsJsonAsync(path + "/tasks", new
        {
            fields = new[]
            {
                new { columnIndex = 1, value = "M" }, new { columnIndex = 0, value = "Manual" },
                new { columnIndex = 3, value = "QA" }, new { columnIndex = 5, value = "a,b" }
            }
        }));
        var last = await ReadSuccess(owner.PostAsJsonAsync(path + "/tasks", NewTask("N", "Last", 1, 0)));
        var replay = await ReadSuccess(owner.PostAsJsonAsync(path + "/csv/import", new { previewId }));
        Assert.Equal(2, replay.GetProperty("importedCount").GetInt32());
        var original = imported.GetProperty("tasks");
        Guid[] order = [last.GetProperty("taskId").GetGuid(), original[1].GetProperty("id").GetGuid(),
            extra.GetProperty("taskId").GetGuid(), original[0].GetProperty("id").GetGuid()];
        await ReadSuccess(owner.PutAsJsonAsync(path + "/tasks/order",
            new { taskIds = order, expectedRevision = last.GetProperty("revision").GetInt64() }));
        await ReadSuccess(owner.PostAsync(path + "/start", null));
        var queue = await owner.GetFromJsonAsync<JsonElement>(path + "/tasks");
        Assert.Equal(order, queue.GetProperty("tasks").EnumerateArray().Select(task => task.GetProperty("id").GetGuid()));
        Assert.Equal("QA", queue.GetProperty("tasks")[2].GetProperty("attributes").GetProperty("Team").GetString());
        decimal[] points = [0, 0.5m, 3, 5];
        for (var index = 0; index < order.Length; index++)
            await ReadSuccess(owner.PostAsJsonAsync(path + $"/tasks/{order[index]}/estimate", new { storyPoints = points[index] }));
        await ReadSuccess(owner.PostAsync(path + "/complete", null));
        var export = await owner.GetStringAsync(path + "/csv/export");
        var csv = new CsvParser(Options.Create(new CsvOptions())).Parse(export);
        Assert.Equal(new[] { "Name", "Name", "", "Team", "SP", "Extra" }, csv.Headers);
        Assert.Equal(6, csv.Rows.Count);
        Assert.Equal(new[] { "First", "A", "raw", " API ", "5", "x" }, csv.Rows[0].Values);
        Assert.Equal(new[] { "", "B", "", "bad", "8", "keep" }, csv.Rows[1].Values);
        Assert.Equal(new[] { "Again", "A", "", "", "7", "x" }, csv.Rows[2].Values);
        Assert.Equal(new[] { "Second", "C", "y", "UI", "0.5", "z" }, csv.Rows[3].Values);
        Assert.Equal(new[] { "Manual", "M", "", "QA", "3", "a,b" }, csv.Rows[4].Values);
        Assert.Equal(new[] { "Last", "N", "", "", "0", "" }, csv.Rows[5].Values);
    }

    [Fact]
    public async Task ManualTasks_ValidateAllFieldsAndDeduplicateConcurrentRequests()
    {
        using var owner = await Login(factory);
        var session = await CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        await ReadSuccess(owner.PostAsync(path + "/start", null));
        var tasks = path + "/tasks";
        await AssertError(owner.PostAsJsonAsync(tasks, NewTask(" ", "First")), HttpStatusCode.BadRequest, "INVALID_TASK");
        await AssertError(owner.PostAsJsonAsync(tasks, NewTask("A", "")), HttpStatusCode.BadRequest, "INVALID_TASK");
        foreach (var invalid in new[] { -1, 0, 8 })
        {
            var fields = new[] { new { columnIndex = 0, value = "A" }, new { columnIndex = invalid, value = "Title" } };
            await AssertError(owner.PostAsJsonAsync(tasks, new { fields }), HttpStatusCode.BadRequest, "INVALID_TASK_FIELD");
        }
        await AssertError(owner.PostAsJsonAsync(tasks, new { fields = new[] { new { columnIndex = 7, value = "5" } } }),
            HttpStatusCode.BadRequest, "STORY_POINTS_NOT_ALLOWED");
        using var withPoints = await owner.PostAsJsonAsync(tasks, new { fields = Array.Empty<object>(), storyPoints = 3 });
        Assert.Equal(HttpStatusCode.BadRequest, withPoints.StatusCode);
        var badLink = new[] { new { columnIndex = 0, value = "A" }, new { columnIndex = 1, value = "Title" },
            new { columnIndex = 3, value = "file:///test" } };
        await AssertError(owner.PostAsJsonAsync(tasks, new { fields = badLink }), HttpStatusCode.BadRequest, "INVALID_TASK");

        owner.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString());
        var responses = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ => owner.PostAsJsonAsync(tasks, NewTask("A", "First"))));
        using var created = Assert.Single(responses, response => response.StatusCode == HttpStatusCode.Created);
        using var replayed = Assert.Single(responses, response => response.StatusCode == HttpStatusCode.OK);
        Assert.Equal(await created.Content.ReadAsStringAsync(), await replayed.Content.ReadAsStringAsync());
        await AssertError(owner.PostAsJsonAsync(tasks, NewTask("B", "Other")), HttpStatusCode.Conflict, "IDEMPOTENCY_KEY_REUSED");
        owner.DefaultRequestHeaders.Remove("Idempotency-Key");
        await AssertError(owner.PostAsJsonAsync(tasks, NewTask("A", "Other")), HttpStatusCode.Conflict, "DUPLICATE_TASK_ID");
        var after = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Single(after.GetProperty("tasks").EnumerateArray());
        Assert.Equal(2, after.GetProperty("revision").GetInt64());
    }
}
