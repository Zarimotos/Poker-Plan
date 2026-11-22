using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PlanningPoker.Api.Data;

namespace PlanningPoker.Api.IntegrationTests;

public class SessionCreationTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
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
