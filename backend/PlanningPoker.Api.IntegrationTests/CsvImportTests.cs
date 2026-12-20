using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Features.Import;

namespace PlanningPoker.Api.IntegrationTests;

public class CsvImportTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    internal static readonly ColumnMapping[] Mapping = [new(0, "TASK_ID"), new(1, "TITLE"), new(2, "FINAL_SP_TARGET")];

    internal static async Task<Guid> Upload(HttpClient client, Guid session, string csv)
    {
        using var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(Encoding.UTF8.GetBytes(csv)), "file", "tasks.csv");
        using var response = await client.PostAsync($"/api/v1/sessions/{session}/csv/preview", form);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("previewId").GetGuid();
    }

    internal static async Task<Guid> Import(HttpClient client, Guid session, string csv = "Key,Title,SP\nA,First,999\nB,Second,old")
    {
        var uploadId = await Upload(client, session, csv);
        var previewId = await ApplyMapping(client, session, uploadId);
        using var imported = await client.PostAsJsonAsync($"/api/v1/sessions/{session}/csv/import", new { previewId });
        imported.EnsureSuccessStatusCode();
        return previewId;
    }

    internal static async Task<Guid> ApplyMapping(HttpClient client, Guid session, Guid previewId,
        ColumnMapping[]? mapping = null)
    {
        using var response = await client.PutAsJsonAsync($"/api/v1/sessions/{session}/csv/preview",
            new { previewId, mapping = mapping ?? Mapping });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("previewId").GetGuid();
    }

    [Fact]
    public async Task MappingRequiresExplicitIndexEvenForFirstColumn()
    {
        using var owner = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(owner);
        var previewId = await Upload(owner, session, "Id,Title,SP\nA,First,");
        object[] mapping = [new { role = "TASK_ID" }, Mapping[1], Mapping[2]];
        var path = $"/api/v1/sessions/{session}/csv/preview";
        using var missing = await owner.PutAsJsonAsync(path, new { previewId, mapping });
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);

        mapping[0] = new { columnIndex = 0, role = "TASK_ID" };
        using var valid = await owner.PutAsJsonAsync(path, new { previewId, mapping });
        Assert.Equal(HttpStatusCode.OK, valid.StatusCode);
        var preview = await valid.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("A", preview.GetProperty("tasks")[0].GetProperty("externalId").GetString());
    }

    [Fact]
    public async Task MixedRows_ImportAllValid_IgnoreOldPoints_KeepMappingAndSource()
    {
        using var client = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(client);
        var previewId = await Upload(client, session, "Ключ,Название,Баллы,Отдел\nA,First,broken, API \nA,Duplicate,3,UI\nB,,8,UI\nC,Last,999,DB");
        var mapping = Mapping.Append(new ColumnMapping(3, "ATTRIBUTE", "Department")).ToArray();
        using var mapped = await client.PutAsJsonAsync($"/api/v1/sessions/{session}/csv/preview", new { previewId, mapping });
        Assert.Equal(HttpStatusCode.OK, mapped.StatusCode);
        var preview = await mapped.Content.ReadFromJsonAsync<JsonElement>();
        previewId = preview.GetProperty("previewId").GetGuid();
        Assert.Equal(2, preview.GetProperty("validTasks").GetInt32());
        Assert.Equal(2, preview.GetProperty("invalidRows").GetInt32());
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Empty(await db.Tasks.Where(task => task.SessionId == session).ToListAsync());
        using var imported = await client.PostAsJsonAsync($"/api/v1/sessions/{session}/csv/import", new { previewId });
        Assert.Equal(HttpStatusCode.Created, imported.StatusCode);
        var tasks = await db.Tasks.Where(task => task.SessionId == session).OrderBy(task => task.Position).ToListAsync();
        Assert.Equal(new[] { "A", "C" }, tasks.Select(task => task.ExternalId));
        Assert.All(tasks, task => Assert.Null(task.FinalStoryPoints));
        Assert.Contains(" API ", tasks[0].AttributesJson);
        Assert.NotNull((await db.CsvImports.FindAsync(session))!.MappingJson);
        using var retry = await client.PostAsJsonAsync($"/api/v1/sessions/{session}/csv/import", new { previewId });
        Assert.Equal(HttpStatusCode.OK, retry.StatusCode);
        Assert.Equal(2, await db.Tasks.CountAsync(task => task.SessionId == session));
        using var form = new MultipartFormDataContent();
        form.Add(new StringContent("A,B,C\nx,y,z"), "file", "other.csv");
        using var second = await client.PostAsync($"/api/v1/sessions/{session}/csv/preview", form);
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
    }

    [Fact]
    public async Task ImportPreservesMultilineTextInPreviewAndStoredSource()
    {
        using var owner = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(owner);
        const string description = "  First\r\n\r\n \t \nSecond  ";
        const string notes = "\n  \r\nNote\t";
        var previewId = await Upload(owner, session,
            $"Id,Title,SP,Description,Notes\r\nA,First,old,\"{description}\",\"{notes}\"");
        ColumnMapping[] mapping = [.. Mapping, new(3, "DESCRIPTION"), new(4, "NOTES")];
        var path = $"/api/v1/sessions/{session}/csv";
        using var mapped = await owner.PutAsJsonAsync(path + "/preview", new { previewId, mapping });
        mapped.EnsureSuccessStatusCode();
        var preview = await mapped.Content.ReadFromJsonAsync<JsonElement>();
        var task = Assert.Single(preview.GetProperty("tasks").EnumerateArray());
        Assert.Equal(description, task.GetProperty("description").GetString());
        Assert.Equal(notes, task.GetProperty("notes").GetString());
        string[] expectedSource = ["A", "First", "old", description, notes];
        Assert.Equal(expectedSource, task.GetProperty("sourceValues").Deserialize<string[]>());

        previewId = preview.GetProperty("previewId").GetGuid();
        using var confirmed = await owner.PostAsJsonAsync(path + "/import", new { previewId });
        Assert.Equal(HttpStatusCode.Created, confirmed.StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var saved = await db.Tasks.SingleAsync(item => item.SessionId == session);
        Assert.Equal(description, saved.Description);
        Assert.Equal(notes, saved.Notes);
        Assert.Equal(expectedSource, JsonSerializer.Deserialize<string[]>(saved.SourceValuesJson));
    }

    [Fact]
    public async Task Remapping_RejectsOldConfirmationAndLateWrites()
    {
        using var firstTab = await ApiClient.Login(factory);
        using var secondTab = factory.CreateClient();
        secondTab.DefaultRequestHeaders.Authorization = firstTab.DefaultRequestHeaders.Authorization;
        var session = await ApiClient.CreateSession(firstTab);
        var path = $"/api/v1/sessions/{session}";
        var uploadId = await Upload(firstTab, session, "Key,Title,Alt title,SP\nA,Original,Replacement,");
        ColumnMapping[] original = [new(0, "TASK_ID"), new(1, "TITLE"), new(3, "FINAL_SP_TARGET")];
        ColumnMapping[] replacement = [new(0, "TASK_ID"), new(2, "TITLE"), new(3, "FINAL_SP_TARGET")];
        var first = await ApplyMapping(firstTab, session, uploadId, original);
        var second = await ApplyMapping(secondTab, session, first, replacement);
        Assert.NotEqual(uploadId, first);
        Assert.NotEqual(first, second);

        using var late = await firstTab.PutAsJsonAsync(path + "/csv/preview", new { previewId = first, mapping = original });
        Assert.Equal(HttpStatusCode.Conflict, late.StatusCode);
        using var stale = await firstTab.PostAsJsonAsync(path + "/csv/import", new { previewId = first });
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        Assert.Equal("STALE_PREVIEW", (await stale.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        var empty = await firstTab.GetFromJsonAsync<JsonElement>(path + "/tasks");
        Assert.Empty(empty.GetProperty("tasks").EnumerateArray());

        using var confirmed = await secondTab.PostAsJsonAsync(path + "/csv/import", new { previewId = second });
        Assert.Equal(HttpStatusCode.Created, confirmed.StatusCode);
        var queue = await secondTab.GetFromJsonAsync<JsonElement>(path + "/tasks");
        Assert.Equal("Replacement", Assert.Single(queue.GetProperty("tasks").EnumerateArray()).GetProperty("title").GetString());
    }

    [Fact]
    public async Task CancelOrReplacePreview_PreventsStaleConfirmation()
    {
        using var client = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(client);
        var first = await Upload(client, session, "A,B,C\nx,y,z");
        var second = await Upload(client, session, "A,B,C\nx,y,z");
        using var stale = await client.PostAsJsonAsync($"/api/v1/sessions/{session}/csv/import", new { previewId = first });
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        using var canceled = await client.DeleteAsync($"/api/v1/sessions/{session}/csv/preview/{second}");
        Assert.Equal(HttpStatusCode.NoContent, canceled.StatusCode);
        using var confirmation = await client.PostAsJsonAsync($"/api/v1/sessions/{session}/csv/import", new { previewId = second });
        Assert.Equal(HttpStatusCode.Conflict, confirmation.StatusCode);
    }

    [Fact]
    public async Task MissingMappingAndForeignOwner_CannotImport()
    {
        using var owner = await ApiClient.Login(factory);
        using var other = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(owner);
        var previewId = await Upload(owner, session, "A,B,C\nx,y,z");
        using var unmapped = await owner.PostAsJsonAsync($"/api/v1/sessions/{session}/csv/import", new { previewId });
        Assert.Equal(HttpStatusCode.BadRequest, unmapped.StatusCode);
        using var foreign = await other.PutAsJsonAsync($"/api/v1/sessions/{session}/csv/preview", new { previewId, mapping = Mapping });
        Assert.Equal(HttpStatusCode.Forbidden, foreign.StatusCode);
    }
}

public class CsvParserTests
{
    private readonly CsvParser parser = new(Options.Create(new CsvOptions()));

    [Theory]
    [InlineData("")]
    [InlineData("A,B,C")]
    [InlineData("A,B,C\n\"unclosed,value")]
    [InlineData("A,B,C\n1,\"closed\"garbage,old")]
    public void InvalidFile_IsRejected(string csv) => Assert.Throws<PlanningPoker.Api.Infrastructure.ApiException>(() => parser.Parse(csv));

    [Fact]
    public void QuotedCommaEscapedQuotesAndMultiline_ArePreserved()
    {
        var document = parser.Parse("A,A,\n1,\"Hello, \"\"world\"\"\nnext line\",old\n2,Second,ignored");
        Assert.Equal("Hello, \"world\"\nnext line", document.Rows[0].Values[1]);
        Assert.Equal(4, document.Rows[1].RowNumber);
        var preview = new CsvValidator().Validate(Guid.NewGuid(), document, CsvImportTests.Mapping.ToList());
        Assert.Equal(2, preview.ValidTasks);
    }

    [Fact]
    public void BlankLinesOutsideRecordsAreSkippedWithoutLosingPhysicalRowNumbers()
    {
        var document = parser.Parse(" \t\r\nId,Title,SP\r1,\"First\r\n\r\n  \nLast\",\n\t \r\n2,,");
        Assert.Equal(new[] { 3, 8 }, document.Rows.Select(row => row.RowNumber));
        Assert.Equal("First\r\n\r\n  \nLast", document.Rows[0].Values[1]);
        var preview = new CsvValidator().Validate(Guid.NewGuid(), document, CsvImportTests.Mapping.ToList());
        Assert.Equal(8, Assert.Single(preview.Tasks, task => !task.IsValid).RowNumber);
    }

    [Fact]
    public void DuplicateColumnMapping_IsRejected()
    {
        var document = parser.Parse("A,B,C\n1,Title,old");
        Assert.Throws<PlanningPoker.Api.Infrastructure.ApiException>(() => new CsvValidator().Validate(Guid.NewGuid(), document,
            [new(0, "TASK_ID"), new(0, "TITLE"), new(2, "FINAL_SP_TARGET")]));
    }
}
