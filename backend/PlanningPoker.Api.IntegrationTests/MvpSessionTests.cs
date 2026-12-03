using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Features.Auth;
using PlanningPoker.Api.Features.Import;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.IntegrationTests;

public class MvpSessionTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    [Fact]
    public async Task SimilarityCorpusKeepsLatestEvaluationWhenCutoffFallsInsideSession()
    {
        using var owner = await ApiClient.Login(factory);
        var historicalId = await ApiClient.CreateSession(owner);
        var current = await ApiClient.CreateSession(owner);
        await CsvImportTests.Import(owner, current, "Id,Title,SP\nX,Password reset,");
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var historical = (await db.Sessions.FindAsync(historicalId))!;
        historical.Status = SessionStatus.COMPLETED;
        var now = DateTimeOffset.UtcNow;
        db.Tasks.AddRange(Enumerable.Range(1, 1001).Select(index => new SessionTask
        {
            Id = Guid.Parse($"00000000-0000-0000-0000-{index:D12}"),
            SessionId = historicalId, ExternalId = index.ToString(), Position = index,
            Title = index == 1001 ? "Password reset" : "Unrelated",
            CreatedAt = now.AddDays(-1), UpdatedAt = index == 1001 ? now : now.AddDays(-1),
            FinalStoryPoints = 5
        }));
        await db.SaveChangesAsync();

        var tasks = await owner.GetFromJsonAsync<JsonElement>($"/api/v1/sessions/{current}/tasks");
        var taskId = tasks.GetProperty("tasks")[0].GetProperty("id").GetGuid();
        var response = await owner.GetFromJsonAsync<JsonElement>($"/api/v1/sessions/{current}/tasks/{taskId}/similar");
        Assert.Equal("Password reset", Assert.Single(response.GetProperty("items").EnumerateArray()).GetProperty("title").GetString());
    }

    [Fact]
    public async Task PeriodicRefreshTokenCleanupPreservesUnexpiredRecords()
    {
        var clock = new ImmediateTickClock();
        var expiredId = Guid.NewGuid().ToString();
        var validId = Guid.NewGuid().ToString();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.UsedRefreshTokens.AddRange(
            new UsedRefreshToken { Id = expiredId, ExpiresAt = clock.GetUtcNow() },
            new UsedRefreshToken { Id = validId, ExpiresAt = clock.GetUtcNow().AddMinutes(1) });
        await db.SaveChangesAsync();
        using var cleanup = new RefreshTokenCleanup(factory.Services.GetRequiredService<IServiceScopeFactory>(),
            clock, NullLogger<RefreshTokenCleanup>.Instance);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        await cleanup.StartAsync(timeout.Token);
        while (await db.UsedRefreshTokens.AnyAsync(record => record.Id == expiredId, timeout.Token))
            await Task.Delay(TimeSpan.FromMilliseconds(20), timeout.Token);
        Assert.True(await db.UsedRefreshTokens.AnyAsync(record => record.Id == validId, timeout.Token));
        await cleanup.StopAsync(timeout.Token);
    }

    private sealed class ImmediateTickClock : TimeProvider
    {
        private readonly DateTimeOffset now = DateTimeOffset.UtcNow;
        public override DateTimeOffset GetUtcNow() => now;
        public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period) =>
            base.CreateTimer(callback, state, TimeSpan.Zero, Timeout.InfiniteTimeSpan);
    }

    [Fact]
    public async Task OwnerCanPageActiveSessionsAndRestoreLatestDraft()
    {
        using var owner = await ApiClient.Login(factory);
        using var outsider = await ApiClient.Login(factory);
        await ApiClient.CreateSession(outsider);
        var active = await ApiClient.CreateSession(owner);
        var old = await ApiClient.CreateSession(owner);
        var path = $"/api/v1/sessions/{active}/csv/preview";
        var upload = await CsvImportTests.Upload(owner, active, "Id,Title,SP\nA,First,");
        await AssertFirstActive(owner, active);
        await CsvImportTests.Upload(owner, old, "Id,Title,SP\nB,Second,");
        var unmapped = await owner.GetFromJsonAsync<JsonElement>(path);
        Assert.Equal(upload, unmapped.GetProperty("previewId").GetGuid());
        Assert.Equal(JsonValueKind.Null, unmapped.GetProperty("mapping").ValueKind);
        var mapped = await CsvImportTests.ApplyMapping(owner, active, upload);
        await AssertFirstActive(owner, active);
        await CsvImportTests.Upload(owner, old, "Id,Title,SP\nB,Second,");
        var draft = await owner.GetFromJsonAsync<JsonElement>(path);
        Assert.Equal(mapped, draft.GetProperty("previewId").GetGuid());
        Assert.Equal("tasks.csv", draft.GetProperty("fileName").GetString());
        Assert.Equal(mapped, draft.GetProperty("preview").GetProperty("previewId").GetGuid());
        Assert.Equal(3, draft.GetProperty("mapping").GetArrayLength());
        using var forbidden = await outsider.GetAsync(path);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        using var cancelled = await owner.DeleteAsync(path + $"/{mapped}");
        Assert.Equal(HttpStatusCode.NoContent, cancelled.StatusCode);

        var first = await owner.GetFromJsonAsync<JsonElement>("/api/v1/sessions?status=active&limit=1");
        Assert.Equal(active, first.GetProperty("items")[0].GetProperty("id").GetGuid());
        var next = first.GetProperty("nextCursor").GetString();
        var second = await owner.GetFromJsonAsync<JsonElement>($"/api/v1/sessions?status=active&limit=1&cursor={next}");
        Assert.Equal(old, second.GetProperty("items")[0].GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null, second.GetProperty("nextCursor").ValueKind);
    }

    [Fact]
    public async Task RefreshRotatesTokenAndOnlyOneConcurrentRequestSucceeds()
    {
        using var client = factory.CreateClient();
        var credentials = new { email = $"{Guid.NewGuid():N}@example.com", displayName = "Host", password = "Test-password-123!" };
        using var registration = await client.PostAsJsonAsync("/api/v1/auth/register", credentials);
        registration.EnsureSuccessStatusCode();
        using var login = await client.PostAsJsonAsync("/api/v1/auth/login", credentials);
        login.EnsureSuccessStatusCode();
        var pair = await login.Content.ReadFromJsonAsync<JsonElement>();
        var refreshToken = pair.GetProperty("refreshToken").GetString()!;
        var requests = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ =>
            client.PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken })));
        try
        {
            var winner = Assert.Single(requests, response => response.IsSuccessStatusCode);
            Assert.Single(requests, response => response.StatusCode == HttpStatusCode.Unauthorized);
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var fingerprint = Convert.ToHexString(SHA256.HashData(WebEncoders.Base64UrlDecode(refreshToken)));
            Assert.True(await db.UsedRefreshTokens.AnyAsync(record => record.Id == fingerprint));
            var replacement = await winner.Content.ReadFromJsonAsync<JsonElement>();
            Assert.NotEqual(refreshToken, replacement.GetProperty("refreshToken").GetString());
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
                "Bearer", replacement.GetProperty("accessToken").GetString());
            using var me = await client.GetAsync("/api/v1/auth/me");
            me.EnsureSuccessStatusCode();
        }
        finally
        {
            foreach (var response in requests) response.Dispose();
        }
    }

    [Fact]
    public async Task GuestRestoresOwnVoteAndOwnerRevealsAndFinalizesIt()
    {
        using var owner = await ApiClient.Login(factory);
        using var outsider = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        await CsvImportTests.Import(owner, session, "Id,Title,SP\nA,First,\nB,Second,");
        using var invitation = await owner.PostAsync(path + "/invitations", null);
        invitation.EnsureSuccessStatusCode();
        var inviteCode = (await invitation.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("inviteCode").GetString();
        using var guest = factory.CreateClient();
        using var badName = await guest.PostAsJsonAsync("/api/v1/sessions/join", new { inviteCode, displayName = "Guest\0name" });
        Assert.Equal(HttpStatusCode.BadRequest, badName.StatusCode);
        var joinRequest = new { inviteCode, displayName = "Guest", joinAttemptId = Guid.NewGuid() };
        using var joined = await guest.PostAsJsonAsync("/api/v1/sessions/join", joinRequest);
        joined.EnsureSuccessStatusCode();
        var membership = await joined.Content.ReadFromJsonAsync<JsonElement>();
        using var retried = await guest.PostAsJsonAsync("/api/v1/sessions/join", joinRequest);
        retried.EnsureSuccessStatusCode();
        var recoveredMembership = await retried.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(membership.GetProperty("participantId").GetGuid(),
            recoveredMembership.GetProperty("participantId").GetGuid());
        var token = new AuthenticationHeaderValue("Bearer", membership.GetProperty("participantToken").GetString());
        guest.DefaultRequestHeaders.Authorization = token;
        using var denied = await outsider.GetAsync(path + "/state");
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        using var scope = factory.Services.CreateScope();
        var connection = scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.GetConnectionString();
        await using var kestrel = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:DefaultConnection", connection);
        });
        kestrel.UseKestrel(0);
        using var kestrelClient = kestrel.CreateClient();
        using var socket = new ClientWebSocket();
        var socketUri = new UriBuilder(kestrelClient.BaseAddress!)
        {
            Scheme = "ws",
            Path = "/api/v1/hubs/sessions",
            Query = $"access_token={Uri.EscapeDataString(token.Parameter!)}"
        };
        await socket.ConnectAsync(socketUri.Uri, timeout.Token);
        await SendFrame(socket, new { protocol = "json", version = 1 }, timeout.Token);
        Assert.False((await ReadFrame(socket, timeout.Token)).TryGetProperty("error", out _));
        await SendFrame(socket, new { type = 1, invocationId = "1", target = "Subscribe", arguments = new[] { session } },
            timeout.Token);
        var subscription = await ReadFrame(socket, timeout.Token);
        Assert.Equal("1", subscription.GetProperty("invocationId").GetString());
        Assert.False(subscription.TryGetProperty("error", out _));
        kestrelClient.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;
        using var start = await kestrelClient.PostAsync(path + "/start", null);
        start.EnsureSuccessStatusCode();
        var update = await ReadFrame(socket, timeout.Token);
        Assert.Equal("SessionChanged", update.GetProperty("target").GetString());
        Assert.Equal(session, update.GetProperty("arguments")[0].GetProperty("sessionId").GetGuid());
        var snapshot = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(snapshot.GetProperty("revision").GetInt64(),
            update.GetProperty("arguments")[0].GetProperty("revision").GetInt64());
        var taskId = snapshot.GetProperty("currentTask").GetProperty("id").GetGuid();
        using var opened = await owner.PostAsJsonAsync(path + "/rounds", new { taskId });
        opened.EnsureSuccessStatusCode();
        var roundId = (await opened.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("roundId").GetGuid();
        var round = path + $"/rounds/{roundId}";
        using var vote = await guest.PutAsJsonAsync(round + "/vote", new { storyPoints = 0 });
        vote.EnsureSuccessStatusCode();
        using var resumed = factory.CreateClient();
        resumed.DefaultRequestHeaders.Authorization = token;
        var restored = await resumed.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal("Sprint 1", restored.GetProperty("sessionName").GetString());
        Assert.Equal("Host", restored.GetProperty("host").GetProperty("displayName").GetString());
        Assert.Equal(2, restored.GetProperty("participants").GetArrayLength());
        Assert.Equal(0, restored.GetProperty("round").GetProperty("ownVote").GetDecimal());
        Assert.True(restored.GetProperty("revision").GetInt64() > snapshot.GetProperty("revision").GetInt64());
        var hidden = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(JsonValueKind.Null, hidden.GetProperty("round").GetProperty("votes").ValueKind);
        using var forbidden = await guest.PostAsync(round + "/reveal", null);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        using var reveal = await owner.PostAsync(round + "/reveal", null);
        reveal.EnsureSuccessStatusCode();
        var revealed = await guest.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(0, revealed.GetProperty("round").GetProperty("votes")[0].GetProperty("storyPoints").GetDecimal());
        using var badComment = await guest.PostAsJsonAsync(path + $"/tasks/{taskId}/comments", new { text = "Bad\0comment" });
        Assert.Equal(HttpStatusCode.BadRequest, badComment.StatusCode);
        using var comment = await guest.PostAsJsonAsync(path + $"/tasks/{taskId}/comments", new { text = "Consider testing" });
        comment.EnsureSuccessStatusCode();
        var comments = await owner.GetFromJsonAsync<JsonElement>(path + $"/tasks/{taskId}/comments");
        Assert.Equal("Consider testing", comments.GetProperty("items")[0].GetProperty("text").GetString());
        using var finalized = await owner.PostAsJsonAsync(round + "/finalize", new { storyPoints = 0.5m });
        finalized.EnsureSuccessStatusCode();
        var summary = await owner.GetFromJsonAsync<JsonElement>(path + "/summary");
        Assert.Equal(0.5m, summary.GetProperty("totalStoryPoints").GetDecimal());
        var next = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal("B", next.GetProperty("currentTask").GetProperty("externalId").GetString());
        Assert.Equal(JsonValueKind.Null, next.GetProperty("round").ValueKind);
        Assert.True(next.GetProperty("canOpenRound").GetBoolean());
        Assert.Equal(1, next.GetProperty("progress").GetProperty("estimatedTasks").GetInt32());
        var last = next.GetProperty("lastCompletedRound");
        Assert.Equal(taskId, last.GetProperty("taskId").GetGuid());
        Assert.Equal(0.5m, last.GetProperty("finalStoryPoints").GetDecimal());
    }

    private static async Task AssertFirstActive(HttpClient owner, Guid expected)
    {
        var page = await owner.GetFromJsonAsync<JsonElement>("/api/v1/sessions?status=active&limit=1");
        Assert.Equal(expected, page.GetProperty("items")[0].GetProperty("id").GetGuid());
    }

    private static Task SendFrame(WebSocket socket, object message, CancellationToken ct) =>
        socket.SendAsync(new ArraySegment<byte>(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(message) + '\u001e')),
            WebSocketMessageType.Text, true, ct);

    private static async Task<JsonElement> ReadFrame(WebSocket socket, CancellationToken ct)
    {
        var buffer = new byte[4096];
        using var message = new MemoryStream();
        WebSocketReceiveResult result;
        do
        {
            result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), ct);
            Assert.Equal(WebSocketMessageType.Text, result.MessageType);
            message.Write(buffer, 0, result.Count);
        } while (!result.EndOfMessage);
        var frame = Encoding.UTF8.GetString(message.ToArray()).TrimEnd('\u001e');
        return JsonSerializer.Deserialize<JsonElement>(frame);
    }

    [Fact]
    public async Task CompletedExportAndSimilarTasksUseStoredEstimates()
    {
        using var owner = await ApiClient.Login(factory);
        var session = await ApiClient.CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        await CsvImportTests.Import(owner, session,
            "Id,Title,SP,Description\nA,Password reset,3,\"Line 1\r\n\r\nLine 2\"\nB,,9,Invalid\nA,Repeat,7,Duplicate");
        using var start = await owner.PostAsync(path + "/start", null);
        start.EnsureSuccessStatusCode();
        var current = await owner.GetFromJsonAsync<JsonElement>(path + "/tasks/current");
        var taskId = current.GetProperty("task").GetProperty("id").GetGuid();
        using var estimate = await owner.PostAsJsonAsync(path + $"/tasks/{taskId}/estimate", new { storyPoints = 0.5m });
        estimate.EnsureSuccessStatusCode();
        using var complete = await owner.PostAsync(path + "/complete", null);
        complete.EnsureSuccessStatusCode();
        using var export = await owner.GetAsync(path + "/csv/export");
        export.EnsureSuccessStatusCode();
        Assert.Equal("text/csv", export.Content.Headers.ContentType?.MediaType);
        var csv = await export.Content.ReadAsStringAsync();
        var document = new CsvParser(Options.Create(new CsvOptions())).Parse(csv);
        Assert.Equal(new[] { "0.5", "9", "7" }, document.Rows.Select(row => row.Values[2]));
        Assert.Equal("Line 1\r\n\r\nLine 2", document.Rows[0].Values[3]);
        var newSession = await ApiClient.CreateSession(owner);
        await CsvImportTests.Import(owner, newSession, "Id,Title,SP\nX,Password reset,");
        var tasks = await owner.GetFromJsonAsync<JsonElement>($"/api/v1/sessions/{newSession}/tasks");
        var target = tasks.GetProperty("tasks")[0].GetProperty("id").GetGuid();
        var similar = await owner.GetFromJsonAsync<JsonElement>($"/api/v1/sessions/{newSession}/tasks/{target}/similar");
        Assert.Equal("ready", similar.GetProperty("status").GetString());
        Assert.Equal(0.5m, similar.GetProperty("items")[0].GetProperty("storyPoints").GetDecimal());
        var active = await owner.GetFromJsonAsync<JsonElement>("/api/v1/sessions?status=active");
        Assert.Equal(newSession, Assert.Single(active.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        var completed = await owner.GetFromJsonAsync<JsonElement>("/api/v1/sessions?status=completed");
        var saved = Assert.Single(completed.GetProperty("items").EnumerateArray());
        Assert.Equal(session, saved.GetProperty("id").GetGuid());
        Assert.Equal(1, saved.GetProperty("totalTasks").GetInt32());
        Assert.Equal(1, saved.GetProperty("estimatedTasks").GetInt32());
        var all = await owner.GetFromJsonAsync<JsonElement>("/api/v1/sessions?status=all");
        Assert.Equal(2, all.GetProperty("items").GetArrayLength());
        using var repeated = await owner.GetAsync(path + "/csv/export");
        repeated.EnsureSuccessStatusCode();
        Assert.Equal(csv, await repeated.Content.ReadAsStringAsync());
        var after = await owner.GetFromJsonAsync<JsonElement>("/api/v1/sessions?status=completed");
        Assert.Equal(saved.GetProperty("updatedAt").GetDateTimeOffset(),
            after.GetProperty("items")[0].GetProperty("updatedAt").GetDateTimeOffset());
    }
}
