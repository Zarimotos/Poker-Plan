using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Features.Import;

namespace PlanningPoker.Api.IntegrationTests;

public class ImportBoundaryTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    [Fact]
    public async Task UploadPreservesExactHeadersInResponseAndStoredDocument()
    {
        using var owner = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(owner);
        string[] expected = ["Title", " Title ", ""];
        using var form = new MultipartFormDataContent();
        form.Add(new StringContent("Title, Title ,\nA,First,"), "file", "tasks.csv");
        using var response = await owner.PostAsync($"/api/v1/sessions/{session}/csv/preview", form);
        response.EnsureSuccessStatusCode();
        var preview = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(expected, preview.GetProperty("columns").EnumerateArray()
            .Select(column => column.GetProperty("name").GetString()));

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var import = await db.CsvImports.FindAsync(session);
        Assert.NotNull(import);
        Assert.Equal(expected, JsonSerializer.Deserialize<CsvDocument>(import.DocumentJson)!.Headers);
    }

    [Theory]
    [InlineData("empty.csv", "", HttpStatusCode.BadRequest)]
    [InlineData("headers.csv", "a,b,c", HttpStatusCode.BadRequest)]
    [InlineData("broken.csv", "a,b,c\n\"broken", HttpStatusCode.BadRequest)]
    [InlineData("other.xlsx", "a,b,c\n1,2,3", HttpStatusCode.UnsupportedMediaType)]
    public async Task InvalidFiles_ReturnExpectedErrors(string filename, string content, HttpStatusCode expected)
    {
        using var client = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(client);
        using var form = new MultipartFormDataContent();
        form.Add(new StringContent(content), "file", filename);
        using var response = await client.PostAsync($"/api/v1/sessions/{session}/csv/preview", form);
        Assert.Equal(expected, response.StatusCode);
        Assert.True((await response.Content.ReadFromJsonAsync<JsonElement>()).TryGetProperty("code", out _));
    }

    [Fact]
    public async Task EncodingSizeAndRowLimits_AreEnforced()
    {
        using var client = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(client);
        var cases = new[]
        {
            (new byte[] { 0xff, 0xfe, 0xff }, HttpStatusCode.BadRequest),
            (new byte[2 * 1024 * 1024 + 1], HttpStatusCode.RequestEntityTooLarge),
            (Encoding.UTF8.GetBytes("a,b,c\n" + string.Join('\n', Enumerable.Range(0, 201).Select(i => $"{i},Title,old"))), HttpStatusCode.BadRequest)
        };
        foreach (var (bytes, expected) in cases)
        {
            using var form = new MultipartFormDataContent();
            form.Add(new ByteArrayContent(bytes), "file", "tasks.csv");
            using var response = await client.PostAsync($"/api/v1/sessions/{session}/csv/preview", form);
            Assert.Equal(expected, response.StatusCode);
        }
    }

    [Fact]
    public async Task ConcurrentImport_DoesNotDuplicateTasks()
    {
        using var client = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(client);
        var previewId = await CsvImportTests.Upload(client, session, "a,b,c\nA,First,old");
        previewId = await CsvImportTests.ApplyMapping(client, session, previewId);
        var responses = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ =>
            client.PostAsJsonAsync($"/api/v1/sessions/{session}/csv/import", new { previewId })));
        try
        {
            Assert.Single(responses, response => response.StatusCode == HttpStatusCode.Created);
            Assert.Single(responses, response => response.StatusCode == HttpStatusCode.OK);
            var queue = await client.GetFromJsonAsync<JsonElement>($"/api/v1/sessions/{session}/tasks");
            Assert.Equal(1, queue.GetProperty("tasks").GetArrayLength());
        }
        finally { foreach (var response in responses) response.Dispose(); }
    }

    [Fact]
    public async Task AllInvalidRows_CannotBeConfirmed()
    {
        using var client = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(client);
        var previewId = await CsvImportTests.Upload(client, session, "a,b,c\n,Title,old\nID,,old");
        previewId = await CsvImportTests.ApplyMapping(client, session, previewId);
        using var import = await client.PostAsJsonAsync($"/api/v1/sessions/{session}/csv/import", new { previewId });
        Assert.Equal(HttpStatusCode.BadRequest, import.StatusCode);
        var queue = await client.GetFromJsonAsync<JsonElement>($"/api/v1/sessions/{session}/tasks");
        Assert.Equal(0, queue.GetProperty("tasks").GetArrayLength());
    }
}
