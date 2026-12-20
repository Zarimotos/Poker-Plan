using System.Data.Common;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using PlanningPoker.Api.Data;
using static PlanningPoker.Api.IntegrationTests.ApiClient;

namespace PlanningPoker.Api.IntegrationTests;

public class LiveHistoryTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    private const string FirstHistory = "id,title,storyPoints\nH1,First,5";
    private const string Replacement = "id,title,storyPoints\nH2,First,0.5\nH3,Second,0";

    [Fact]
    public async Task UploadAndReplacement_KeepVotesAndFinalEstimatesAndRejectStaleReferences()
    {
        using var owner = await Login(factory);
        var session = await CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        var history = path + "/history";
        await CsvImportTests.Import(owner, session);
        using var guest = await Join(factory, owner, session);
        using var other = await Login(factory);
        await ReadSuccess(owner.PostAsync(path + "/start", null));
        var state = await guest.GetFromJsonAsync<JsonElement>(path + "/state");
        var taskId = state.GetProperty("currentTask").GetProperty("id").GetGuid();
        var similar = path + $"/tasks/{taskId}/similar";
        var missing = await guest.GetFromJsonAsync<JsonElement>(similar);
        Assert.Equal("unavailable", missing.GetProperty("resultState").GetString());
        Assert.False(state.GetProperty("history").GetProperty("canUpload").GetBoolean());
        using var forbidden = await PutHistory(guest, history, FirstHistory);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        await AssertError(PutHistory(other, history, FirstHistory), HttpStatusCode.Forbidden, "OWNER_REQUIRED");
        var opened = await ReadSuccess(owner.PostAsJsonAsync(path + "/rounds", new { taskId }));
        var roundId = opened.GetProperty("roundId").GetGuid();
        var round = path + $"/rounds/{roundId}";
        await ReadSuccess(guest.PutAsJsonAsync(round + "/vote", new { storyPoints = 8 }));

        var first = await ReadSuccess(PutHistory(owner, history + "?expectedVersion=0", FirstHistory));
        var version = first.GetProperty("version").GetInt64();
        Assert.True(version > 0);
        var old = await guest.GetFromJsonAsync<JsonElement>(similar + $"?historyVersion={version}");
        Assert.Equal("H1", old.GetProperty("items")[0].GetProperty("id").GetString());
        await AssertError(PutHistory(owner, history + "?expectedVersion=0", Replacement), HttpStatusCode.Conflict, "HISTORY_CHANGED");
        var second = await ReadSuccess(PutHistory(owner, history + $"?expectedVersion={version}", Replacement));
        var updated = second.GetProperty("version").GetInt64();
        Assert.True(updated > version);
        await AssertError(guest.GetAsync(similar + $"?historyVersion={version}"), HttpStatusCode.Conflict, "HISTORY_CHANGED");
        var current = await guest.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(updated, current.GetProperty("history").GetProperty("version").GetInt64());
        Assert.Equal("ready", current.GetProperty("history").GetProperty("status").GetString());
        Assert.Equal(roundId, current.GetProperty("round").GetProperty("id").GetGuid());
        Assert.Equal(8, current.GetProperty("round").GetProperty("ownVote").GetDecimal());
        Assert.Equal(JsonValueKind.Null, current.GetProperty("round").GetProperty("votes").ValueKind);
        var latest = similar + $"?historyVersion={updated}";
        Assert.Equal(await owner.GetStringAsync(latest), await guest.GetStringAsync(latest));
        var result = await guest.GetFromJsonAsync<JsonElement>(latest);
        Assert.Equal(taskId, result.GetProperty("taskId").GetGuid());
        Assert.Equal(updated, result.GetProperty("historyVersion").GetInt64());
        Assert.Equal("H2", Assert.Single(result.GetProperty("items").EnumerateArray()).GetProperty("id").GetString());

        await ReadSuccess(owner.PostAsync(round + "/reveal", null));
        await ReadSuccess(owner.PostAsJsonAsync(round + "/finalize", new { storyPoints = 3 }));
        await AssertError(guest.GetAsync(latest), HttpStatusCode.Conflict, "TASK_NOT_CURRENT");
        var next = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        var nextId = next.GetProperty("currentTask").GetProperty("id").GetGuid();
        var nextUrl = path + $"/tasks/{nextId}/similar";
        var nextResult = await guest.GetFromJsonAsync<JsonElement>(nextUrl);
        Assert.Equal(0, nextResult.GetProperty("items")[0].GetProperty("storyPoints").GetDecimal());
        await ReadSuccess(PutHistory(owner, history, FirstHistory));
        var empty = await guest.GetFromJsonAsync<JsonElement>(nextUrl);
        Assert.Equal("empty", empty.GetProperty("resultState").GetString());
        Assert.Empty(empty.GetProperty("items").EnumerateArray());
        var summary = await owner.GetFromJsonAsync<JsonElement>(path + "/summary");
        Assert.Equal(3, summary.GetProperty("totalStoryPoints").GetDecimal());
        await ReadSuccess(owner.PostAsJsonAsync(path + $"/tasks/{nextId}/estimate", new { storyPoints = 0 }));
        var completed = await ReadSuccess(owner.PostAsync(path + "/complete", null));
        await AssertError(PutHistory(owner, history, Replacement), HttpStatusCode.Conflict, "HISTORY_LOCKED");
        var after = await guest.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(completed.GetProperty("revision").GetInt64(), after.GetProperty("revision").GetInt64());
    }

    [Fact]
    public async Task FailedUpload_SharesErrorAndKeepsOnlyPreviouslyAcceptedData()
    {
        using var owner = await Login(factory);
        var session = await CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        var history = path + "/history";
        using var guest = await Join(factory, owner, session);
        await CsvImportTests.Import(owner, session);
        await ReadSuccess(owner.PostAsync(path + "/start", null));
        var start = await guest.GetFromJsonAsync<JsonElement>(path + "/state");
        var taskId = start.GetProperty("currentTask").GetProperty("id").GetGuid();
        var similar = path + $"/tasks/{taskId}/similar";
        await AssertError(PutHistory(owner, history, "id,title\nA,First"), HttpStatusCode.BadRequest, "HISTORY_REQUIRED_COLUMNS");
        var failed = await guest.GetFromJsonAsync<JsonElement>(similar);
        Assert.Equal("error", failed.GetProperty("resultState").GetString());
        Assert.Empty(failed.GetProperty("items").EnumerateArray());
        Assert.Equal(0, failed.GetProperty("historyVersion").GetInt64());
        var accepted = await ReadSuccess(PutHistory(owner, history, FirstHistory));
        var version = accepted.GetProperty("version").GetInt64();
        await AssertError(PutHistory(owner, history, "id,title,storyPoints\nA,First,oops"),
            HttpStatusCode.UnprocessableEntity, "HISTORY_NO_VALID_ROWS");
        var report = await owner.GetFromJsonAsync<JsonElement>(history);
        Assert.Equal(version, report.GetProperty("version").GetInt64());
        Assert.Equal(1, report.GetProperty("acceptedRows").GetInt32());
        foreach (var client in new[] { owner, guest })
        {
            var state = await client.GetFromJsonAsync<JsonElement>(path + "/state");
            var status = state.GetProperty("history");
            Assert.Equal("error", status.GetProperty("status").GetString());
            Assert.Equal("HISTORY_NO_VALID_ROWS", status.GetProperty("errorCode").GetString());
            Assert.Equal(version, status.GetProperty("version").GetInt64());
            Assert.True(status.GetProperty("revision").GetInt64() > version);
            var prior = await client.GetFromJsonAsync<JsonElement>(similar);
            Assert.Equal("error", prior.GetProperty("resultState").GetString());
            Assert.Equal(version, prior.GetProperty("historyVersion").GetInt64());
            Assert.Equal("H1", prior.GetProperty("items")[0].GetProperty("id").GetString());
        }

        await ReadSuccess(owner.PostAsJsonAsync(path + $"/tasks/{taskId}/estimate", new { storyPoints = 0 }));
        await ReadSuccess(PutHistory(owner, history, Replacement));
        var recovered = await guest.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal("ready", recovered.GetProperty("history").GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, recovered.GetProperty("history").GetProperty("errorCode").ValueKind);
        Assert.Equal(1, recovered.GetProperty("progress").GetProperty("estimatedTasks").GetInt32());
    }

    [Fact]
    public async Task SlowReplacement_IsVisibleToBothRolesAndDoesNotHoldTheVotingLock()
    {
        using var owner = await Login(factory);
        var session = await CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        using var guest = await Join(factory, owner, session);
        await CsvImportTests.Import(owner, session);
        var accepted = await ReadSuccess(PutHistory(owner, path + "/history", FirstHistory));
        var version = accepted.GetProperty("version").GetInt64();
        await ReadSuccess(owner.PostAsync(path + "/start", null));
        var state = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        var taskId = state.GetProperty("currentTask").GetProperty("id").GetGuid();
        var similar = path + $"/tasks/{taskId}/similar";
        var opened = await ReadSuccess(owner.PostAsJsonAsync(path + "/rounds", new { taskId }));
        var round = path + "/rounds/" + opened.GetProperty("roundId").GetGuid();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        var file = new PausedFile(Replacement, timeout.Token);
        using var form = new MultipartFormDataContent { { file, "file", "history.csv" } };
        await using var server = StreamingServer();
        using var writer = server.CreateClient();
        writer.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;
        var upload = writer.PutAsync(path + "/history", form, timeout.Token);
        try
        {
            var pending = await WaitForUpload(guest, path, upload, timeout.Token);
            Assert.Equal(version, pending.GetProperty("version").GetInt64());
            Assert.True(pending.GetProperty("pendingUntil").GetDateTimeOffset() > DateTimeOffset.UtcNow);
            var hostState = await owner.GetFromJsonAsync<JsonElement>(path + "/state", timeout.Token);
            Assert.Equal("updating", hostState.GetProperty("history").GetProperty("status").GetString());
            Assert.False(hostState.GetProperty("history").GetProperty("canUpload").GetBoolean());
            var updating = await guest.GetFromJsonAsync<JsonElement>(similar, timeout.Token);
            Assert.Equal("updating", updating.GetProperty("resultState").GetString());
            Assert.Empty(updating.GetProperty("items").EnumerateArray());
            await AssertError(PutHistory(owner, path + "/history", FirstHistory), HttpStatusCode.Conflict, "HISTORY_UPDATING");
            await ReadSuccess(guest.PutAsJsonAsync(round + "/vote", new { storyPoints = 5 }, timeout.Token));
        }
        finally { file.Release(); }
        var result = await ReadSuccess(upload);
        Assert.True(result.GetProperty("version").GetInt64() > version);
        var restored = await guest.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(5, restored.GetProperty("round").GetProperty("ownVote").GetDecimal());
        Assert.Equal("ready", restored.GetProperty("history").GetProperty("status").GetString());
        var references = await guest.GetFromJsonAsync<JsonElement>(similar);
        Assert.Equal("H2", references.GetProperty("items")[0].GetProperty("id").GetString());
    }

    [Fact]
    public async Task ExpiredUpload_CanBeReplacedAndOldRequestCannotOverwriteTheResult()
    {
        using var owner = await Login(factory);
        var session = await CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        await ReadSuccess(owner.PostAsync(path + "/start", null));
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        var file = new PausedFile(FirstHistory, timeout.Token);
        using var form = new MultipartFormDataContent { { file, "file", "old.csv" } };
        await using var server = StreamingServer();
        using var writer = server.CreateClient();
        writer.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;
        var old = writer.PutAsync(path + "/history", form, timeout.Token);
        long version;
        try
        {
            await WaitForUpload(owner, path, old, timeout.Token);
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var past = DateTimeOffset.UtcNow.AddMinutes(-1);
            await db.Sessions.Where(item => item.Id == session)
                .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.HistoryPendingUntil, past));
            var state = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
            Assert.Equal("error", state.GetProperty("history").GetProperty("status").GetString());
            Assert.True(state.GetProperty("history").GetProperty("canUpload").GetBoolean());
            var newer = await ReadSuccess(PutHistory(owner, path + "/history", Replacement));
            version = newer.GetProperty("version").GetInt64();
        }
        finally { file.Release(); }
        await AssertError(old, HttpStatusCode.Conflict, "HISTORY_CHANGED");
        var saved = await owner.GetFromJsonAsync<JsonElement>(path + "/history");
        Assert.Equal(version, saved.GetProperty("version").GetInt64());
        Assert.Equal(2, saved.GetProperty("acceptedRows").GetInt32());
        var latest = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal("ready", latest.GetProperty("history").GetProperty("status").GetString());
    }

    [Fact]
    public async Task CompletingTheSession_RejectsAnUploadAlreadyInFlight()
    {
        using var owner = await Login(factory);
        var session = await CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        await CsvImportTests.Import(owner, session, "ID,Title,SP\nA,First,");
        await ReadSuccess(owner.PostAsync(path + "/start", null));
        var current = await owner.GetFromJsonAsync<JsonElement>(path + "/tasks/current");
        var id = current.GetProperty("task").GetProperty("id").GetGuid();
        await ReadSuccess(owner.PostAsJsonAsync(path + $"/tasks/{id}/estimate", new { storyPoints = 0 }));
        await using var server = StreamingServer();
        using var writer = server.CreateClient();
        writer.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        var file = new PausedFile(FirstHistory, timeout.Token);
        using var form = new MultipartFormDataContent { { file, "file", "history.csv" } };
        var upload = writer.PutAsync(path + "/history", form, timeout.Token);
        JsonElement completed;
        try
        {
            await WaitForUpload(owner, path, upload, timeout.Token);
            completed = await ReadSuccess(owner.PostAsync(path + "/complete", null));
        }
        finally { file.Release(); }
        await AssertError(upload, HttpStatusCode.Conflict, "HISTORY_CHANGED");
        await AssertError(owner.GetAsync(path + "/history"), HttpStatusCode.NotFound, "HISTORY_NOT_FOUND");
        var final = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        Assert.Equal(completed.GetProperty("revision").GetInt64(), final.GetProperty("revision").GetInt64());
        Assert.Equal("unavailable", final.GetProperty("history").GetProperty("status").GetString());
    }

    [Theory]
    [InlineData(true, "HISTORY_CHANGED")]
    [InlineData(false, "TASK_NOT_CURRENT")]
    public async Task ChangeAfterReadSnapshot_InvalidatesInFlightRanking(bool replace, string code)
    {
        using var owner = await Login(factory);
        var session = await CreateSession(owner);
        var path = $"/api/v1/sessions/{session}";
        await CsvImportTests.Import(owner, session);
        await ReadSuccess(PutHistory(owner, path + "/history", FirstHistory));
        await ReadSuccess(owner.PostAsync(path + "/start", null));
        var state = await owner.GetFromJsonAsync<JsonElement>(path + "/state");
        var id = state.GetProperty("currentTask").GetProperty("id").GetGuid();

        // Change the data after the reader has committed its repeatable-read snapshot and before sending the results.
        var interceptor = new AfterSnapshot(async () =>
        {
            if (replace) await ReadSuccess(PutHistory(owner, path + "/history", Replacement));
            else await ReadSuccess(owner.PostAsJsonAsync(path + $"/tasks/{id}/estimate", new { storyPoints = 3 }));
        });
        await using var delayed = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.AddDbContext<AppDbContext>(options => options.AddInterceptors(interceptor))));
        using var reader = delayed.CreateClient();
        reader.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;
        await AssertError(reader.GetAsync(path + $"/tasks/{id}/similar"), HttpStatusCode.Conflict, code);
    }

    private sealed class AfterSnapshot(Func<Task> change) : DbTransactionInterceptor
    {
        public override Task TransactionCommittedAsync(DbTransaction transaction, TransactionEndEventData eventData,
            CancellationToken cancellationToken = default) => change();
    }

    private WebApplicationFactory<Program> StreamingServer()
    {
        var server = factory.WithWebHostBuilder(_ => { });
        server.UseKestrel(0);
        // The redirect handler buffers request bodies for replay before sending them.
        server.ClientOptions.AllowAutoRedirect = false;
        return server;
    }

    private static async Task<JsonElement> WaitForUpload(HttpClient client, string path,
        Task<HttpResponseMessage> upload, CancellationToken ct)
    {
        while (true)
        {
            if (upload.IsCompleted) throw new InvalidOperationException($"Upload already returned {(await upload).StatusCode}.");
            var state = await client.GetFromJsonAsync<JsonElement>(path + "/state", ct);
            var history = state.GetProperty("history");
            if (history.GetProperty("status").GetString() == "updating") return history;
            await Task.Delay(20, ct);
        }
    }

    private sealed class PausedFile(string data, CancellationToken ct) : HttpContent
    {
        private readonly TaskCompletionSource release = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public void Release() => release.TrySetResult();

        protected override async Task SerializeToStreamAsync(Stream stream, TransportContext? context)
        {
            var bytes = System.Text.Encoding.UTF8.GetBytes(data);
            await stream.WriteAsync(bytes.AsMemory(0, 1), ct);
            await stream.FlushAsync(ct);
            await release.Task.WaitAsync(ct);
            await stream.WriteAsync(bytes.AsMemory(1), ct);
        }

        protected override bool TryComputeLength(out long length)
        {
            length = 0;
            return false;
        }
    }
}
