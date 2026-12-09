using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace PlanningPoker.Api.IntegrationTests;

public class AuthenticationTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    [Fact]
    public async Task Session_RequiresLoginAndOwner()
    {
        using var anonymous = factory.CreateClient();
        using var denied = await anonymous.PostAsJsonAsync("/api/v1/sessions", new { name = "Sprint" });
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        using var owner = await ApiClient.Login(factory);
        var id = await ApiClient.CreateSession(owner);
        using var session = await owner.GetAsync($"/api/v1/sessions/{id}");
        Assert.Equal(HttpStatusCode.OK, session.StatusCode);
        var body = await session.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Host", body.GetProperty("hostName").GetString());
        using var other = await ApiClient.Login(factory);
        using var forbidden = await other.GetAsync($"/api/v1/sessions/{id}");
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        using var missing = await owner.GetAsync($"/api/v1/sessions/{Guid.NewGuid()}");
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
    }

    [Fact]
    public async Task Login_RejectsIncorrectPasswordAndTamperedToken()
    {
        using var client = factory.CreateClient();
        var email = $"{Guid.NewGuid():N}@example.com";
        using var registered = await client.PostAsJsonAsync("/api/v1/auth/register",
            new { displayName = "Host", email, password = "correct-password" });
        registered.EnsureSuccessStatusCode();
        using var bad = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password = "wrong-password" });
        Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);
        client.DefaultRequestHeaders.Authorization = new("Bearer", "invalid-token");
        using var me = await client.GetAsync("/api/v1/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, me.StatusCode);
    }
}
