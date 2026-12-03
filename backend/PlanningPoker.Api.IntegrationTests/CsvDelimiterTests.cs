using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Options;
using PlanningPoker.Api.Features.Import;

namespace PlanningPoker.Api.IntegrationTests;

public class CsvDelimiterTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    [Fact]
    public async Task ConfiguredDelimiterAppliesToQueueAndHistoryAndSurvivesExport()
    {
        using var owner = await ApiClient.Login(factory);
        using var configured = factory.WithWebHostBuilder(builder => builder.UseSetting("Csv:Delimiter", ";"));
        using var alternate = configured.CreateClient();
        alternate.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;
        var session = await ApiClient.CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";

        await CsvImportTests.Import(alternate, session, "ID;Title;SP\nA;\"Reset password; for a,\"\"b\"\"\";9");
        using var history = new MultipartFormDataContent();
        history.Add(new StringContent("id;title;storyPoints\nH1;Reset password;0.5"), "file", "history.csv");
        using var uploadedHistory = await alternate.PutAsync(path + "/history", history);
        uploadedHistory.EnsureSuccessStatusCode();
        using var start = await owner.PostAsync(path + "/start", null);
        start.EnsureSuccessStatusCode();
        var current = await owner.GetFromJsonAsync<JsonElement>(path + "/tasks/current");
        var taskId = current.GetProperty("task").GetProperty("id").GetGuid();
        var similar = await owner.GetFromJsonAsync<JsonElement>(path + $"/tasks/{taskId}/similar");
        Assert.Equal("H1", similar.GetProperty("items")[0].GetProperty("id").GetString());
        using var estimate = await owner.PostAsJsonAsync(path + $"/tasks/{taskId}/estimate", new { storyPoints = 3 });
        estimate.EnsureSuccessStatusCode();
        using var complete = await owner.PostAsync(path + "/complete", null);
        complete.EnsureSuccessStatusCode();
        var exported = await owner.GetStringAsync(path + "/csv/export");
        var parser = new CsvParser(Options.Create(new CsvOptions { Delimiter = ';' }));
        var decoded = parser.Parse(exported);
        Assert.Equal(new[] { "A", "Reset password; for a,\"b\"", "3" }, Assert.Single(decoded.Rows).Values);
    }
}

public class CsvDocumentCompatibilityTests
{
    [Fact]
    public void StoredDocumentWithoutDelimiterUsesComma()
    {
        var document = JsonSerializer.Deserialize<CsvDocument>("""{"Headers":["ID","Title","SP"],"Rows":[]}""");
        Assert.Equal(',', document!.Delimiter);
    }
}
