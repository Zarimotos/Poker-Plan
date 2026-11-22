using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PlanningPoker.Api.Data;

namespace PlanningPoker.Api.IntegrationTests;

public class ImportRollbackTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    [Fact]
    public async Task LockedSession_ImportTimesOutAndCanBeRetried()
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        using var limited = factory.WithWebHostBuilder(builder => builder.UseSetting("Csv:TimeoutSeconds", "1"));
        using var owner = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(owner);
        var path = $"/api/v1/sessions/{session}/csv";
        var previewId = await CsvImportTests.Upload(owner, session, "Key,Title,SP\nA,First,");
        using var mapped = await owner.PutAsJsonAsync(path + "/preview", new { previewId, mapping = CsvImportTests.Mapping });
        mapped.EnsureSuccessStatusCode();
        using var client = limited.CreateClient();
        client.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;

        await using (var transaction = await db.Database.BeginTransactionAsync())
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"""SELECT "Id" FROM "Sessions" WHERE "Id" = {session} FOR UPDATE""");
            using var timeout = await client.PostAsJsonAsync(path + "/import", new { previewId });
            Assert.Equal(HttpStatusCode.GatewayTimeout, timeout.StatusCode);
            Assert.Equal("CSV_TIMEOUT", (await timeout.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        }
        Assert.False(await db.Tasks.AnyAsync(task => task.SessionId == session));
        using var retried = await owner.PostAsJsonAsync(path + "/import", new { previewId });
        Assert.Equal(HttpStatusCode.Created, retried.StatusCode);
    }

    [Fact]
    public async Task DatabaseRejectsOneTask_RollsBackWholeImportAndAllowsRetry()
    {
        using var client = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(client);
        var path = $"/api/v1/sessions/{session}";
        var previewId = await CsvImportTests.Upload(client, session, "Key,Title,SP\nA,First,\nB,Second,");
        using var mapped = await client.PutAsJsonAsync(path + "/csv/preview", new { previewId, mapping = CsvImportTests.Mapping });
        mapped.EnsureSuccessStatusCode();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        // The isolated database rejects a row that has already passed CSV validation.
        await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Tasks" ADD CONSTRAINT "TestRejectSecond" CHECK ("ExternalId" <> 'B')""");
        try
        {
            using var failed = await client.PostAsJsonAsync(path + "/csv/import", new { previewId });
            Assert.Equal(HttpStatusCode.InternalServerError, failed.StatusCode);
            Assert.False(await db.Tasks.AnyAsync(task => task.SessionId == session));
            Assert.False(await db.CsvImports.Where(import => import.SessionId == session).Select(import => import.Confirmed).SingleAsync());
            var summary = await client.GetFromJsonAsync<JsonElement>(path + "/summary");
            Assert.Equal("CREATED", summary.GetProperty("status").GetString());
        }
        finally
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Tasks" DROP CONSTRAINT "TestRejectSecond" """);
        }

        using var retried = await client.PostAsJsonAsync(path + "/csv/import", new { previewId });
        Assert.Equal(HttpStatusCode.Created, retried.StatusCode);
        Assert.Equal(2, await db.Tasks.CountAsync(task => task.SessionId == session));
    }
}
