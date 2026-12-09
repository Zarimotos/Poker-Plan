using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PlanningPoker.Api.Data;

namespace PlanningPoker.Api.IntegrationTests;

public class SessionCreationTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    [Fact]
    public async Task AllowedOriginCanReadCreatedSessionLocation()
    {
        const string origin = "http://localhost:5173";
        using var owner = await ApiClient.Login(factory);
        using var configured = factory.WithWebHostBuilder(builder => builder.UseSetting("Cors:AllowedOrigins:0", origin));
        using var client = configured.CreateClient();
        client.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;
        client.DefaultRequestHeaders.Add("Origin", origin);
        using var response = await client.PostAsJsonAsync("/api/v1/sessions", new { name = "Sprint" });
        var id = await CreatedId(response);
        Assert.Equal($"/api/v1/sessions/{id}", response.Headers.Location?.OriginalString);
        Assert.Equal(origin, Assert.Single(response.Headers.GetValues("Access-Control-Allow-Origin")));
        Assert.Contains("Location", response.Headers.GetValues("Access-Control-Expose-Headers")
            .SelectMany(value => value.Split(',', StringSplitOptions.TrimEntries)), StringComparer.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task GetSession_DatabaseConnectionFailureReturnsServiceUnavailable()
    {
        using var owner = await ApiClient.Login(factory);
        var id = await ApiClient.CreateSession(owner);
        using var unavailable = factory.WithWebHostBuilder(builder => builder.UseSetting(
            "ConnectionStrings:DefaultConnection", "Host=127.0.0.1;Port=1;Database=unused;Timeout=1;Pooling=false"));
        using var client = unavailable.CreateClient();
        client.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;
        using var response = await client.GetAsync($"/api/v1/sessions/{id}");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal("DATABASE_UNAVAILABLE", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }

    [Theory]
    [InlineData("invalid")]
    [InlineData("00000000-0000-0000-0000-000000000000")]
    public async Task GetSession_InvalidIdReturnsBadRequest(string id)
    {
        using var owner = await ApiClient.Login(factory);
        using var response = await owner.GetAsync($"/api/v1/sessions/{id}");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("INVALID_SESSION_ID", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }

    [Fact]
    public async Task ParallelRequestsAndRetry_ReturnTheSameSession()
    {
        using var owner = await ApiClient.Login(factory);
        var key = Guid.NewGuid().ToString("N");
        var responses = await Task.WhenAll(Create(owner, key, "Sprint"), Create(owner, key, " Sprint "));
        try
        {
            var id = await CreatedId(responses[0]);
            Assert.Equal(id, await CreatedId(responses[1]));
            Assert.Equal(responses[0].Headers.Location, responses[1].Headers.Location);

            using var retry = await Create(owner, key, "Sprint", "/sessions");
            Assert.Equal(id, await CreatedId(retry));
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(1, await db.Sessions.CountAsync(session => session.CreationKey == key));
        }
        finally
        {
            foreach (var response in responses) response.Dispose();
        }
    }

    [Fact]
    public async Task AKeyIsScopedToItsOwnerAndCannotBeReusedForDifferentInput()
    {
        using var owner = await ApiClient.Login(factory);
        using var anotherOwner = await ApiClient.Login(factory);
        var key = Guid.NewGuid().ToString("N");
        using var original = await Create(owner, key, "Sprint");
        var id = await CreatedId(original);
        using var conflict = await Create(owner, key, "Different sprint");
        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        Assert.Equal("IDEMPOTENCY_KEY_REUSED",
            (await conflict.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());

        using var independent = await Create(anotherOwner, key, "Different sprint");
        Assert.NotEqual(id, await CreatedId(independent));
    }

    [Fact]
    public async Task InvalidHeaderAndBlankNameAreRejectedWithoutConsumingKey()
    {
        using var owner = await ApiClient.Login(factory);
        using var invalid = await Create(owner, "invalid key", "Sprint");
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        var key = Guid.NewGuid().ToString("N");
        using var blank = await Create(owner, key, "   ");
        Assert.Equal(HttpStatusCode.BadRequest, blank.StatusCode);
        using var valid = await Create(owner, key, "Sprint");
        Assert.Equal(HttpStatusCode.Created, valid.StatusCode);
    }

    private static async Task<HttpResponseMessage> Create(HttpClient client, string key, string name,
        string path = "/api/v1/sessions")
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(new { name }) };
        request.Headers.Add("Idempotency-Key", key);
        return await client.SendAsync(request);
    }

    private static async Task<Guid> CreatedId(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var payload = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(payload.TryGetProperty("creationKey", out _));
        return payload.GetProperty("id").GetGuid();
    }
}
