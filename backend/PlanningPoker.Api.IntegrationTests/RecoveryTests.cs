using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.IntegrationTests;

public class RecoveryTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    [Fact]
    public async Task PreviewMigration_InvalidatesOnlyUnconfirmedMappedPreviews()
    {
        await using var isolated = new TestApiFactory();
        await isolated.InitializeAsync();
        try
        {
            using var scope = isolated.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var migrator = db.GetService<IMigrator>();
            await migrator.MigrateAsync("AddSessionCreationKey");

            using var client = await ApiClient.Login(isolated);
            var draft = await ApiClient.CreateSession(client);
            var uploaded = await CsvImportTests.Upload(client, draft, "Id,Title,SP\nA,First,");
            var previewId = await CsvImportTests.ApplyMapping(client, draft, uploaded);
            var confirmed = await ApiClient.CreateSession(client);
            var confirmedId = await CsvImportTests.Import(client, confirmed);

            await migrator.MigrateAsync();
            using var stale = await client.PostAsJsonAsync($"/api/v1/sessions/{draft}/csv/import", new { previewId });
            Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
            Assert.False(await db.Tasks.AnyAsync(task => task.SessionId == draft));
            using var replay = await client.PostAsJsonAsync($"/api/v1/sessions/{confirmed}/csv/import", new { previewId = confirmedId });
            Assert.Equal(HttpStatusCode.OK, replay.StatusCode);
        }
        finally { await ((IAsyncLifetime)isolated).DisposeAsync(); }
    }

    [Fact]
    public async Task NewApplicationHost_RestoresImportedQueueAndConfirmedPoints()
    {
        using var client = await ApiClient.Login(factory);
        var sessionId = await ApiClient.CreateSession(client);
        await CsvImportTests.Import(client, sessionId);
        using var start = await client.PostAsync($"/api/v1/sessions/{sessionId}/start", null);
        start.EnsureSuccessStatusCode();
        var current = await client.GetFromJsonAsync<JsonElement>($"/api/v1/sessions/{sessionId}/tasks/current");
        var taskId = current.GetProperty("task").GetProperty("id").GetGuid();
        using var estimate = await client.PostAsJsonAsync($"/api/v1/sessions/{sessionId}/tasks/{taskId}/estimate", new { storyPoints = 3 });
        estimate.EnsureSuccessStatusCode();
        using var scope = factory.Services.CreateScope();
        var connection = scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.GetConnectionString();
        await using var restarted = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:DefaultConnection", connection);
        });
        using var reopened = restarted.CreateClient();
        reopened.DefaultRequestHeaders.Authorization = client.DefaultRequestHeaders.Authorization;
        var queue = await reopened.GetFromJsonAsync<JsonElement>($"/api/v1/sessions/{sessionId}/tasks");
        Assert.Equal(3, queue.GetProperty("tasks")[0].GetProperty("finalStoryPoints").GetDecimal());
        var next = await reopened.GetFromJsonAsync<JsonElement>($"/api/v1/sessions/{sessionId}/tasks/current");
        Assert.Equal("B", next.GetProperty("task").GetProperty("externalId").GetString());
    }

    [Fact]
    public async Task LegacyDatabaseUpgrade_PreservesSessionWithoutGrantingOwnership()
    {
        await using var isolated = new TestApiFactory();
        await isolated.InitializeAsync();
        try
        {
            using var scope = isolated.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var migrator = db.GetService<IMigrator>();
            await migrator.MigrateAsync("20261110202244_AddUsers");
            var id = Guid.NewGuid();
            var created = DateTimeOffset.UtcNow.AddDays(-10);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO \"Sessions\" (\"Id\", \"Name\", \"HostName\", \"CreatedAt\") VALUES ({id}, 'Legacy', 'Original host', {created})");
            await migrator.MigrateAsync();
            var session = await db.Sessions.SingleAsync(session => session.Id == id);
            Assert.Equal(SessionStatus.CREATED, session.Status);
            Assert.Equal(session.CreatedAt, session.UpdatedAt);
            Assert.Null(session.OwnerId);
            using var user = await ApiClient.Login(isolated);
            using var response = await user.GetAsync($"/api/v1/sessions/{id}");
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        }
        finally { await ((IAsyncLifetime)isolated).DisposeAsync(); }
    }
}
