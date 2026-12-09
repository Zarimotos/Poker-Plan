using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace PlanningPoker.Api.IntegrationTests;

internal static class ApiClient
{
    public static async Task<HttpClient> Login(TestApiFactory factory)
    {
        var client = factory.CreateClient();
        var credentials = new { email = $"{Guid.NewGuid():N}@example.com", password = "Test-password-123!", displayName = "Host" };
        using var registered = await client.PostAsJsonAsync("/api/v1/auth/register", credentials);
        registered.EnsureSuccessStatusCode();
        using var login = await client.PostAsJsonAsync("/api/v1/auth/login", credentials);
        login.EnsureSuccessStatusCode();
        var body = await login.Content.ReadFromJsonAsync<JsonElement>();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        return client;
    }

    public static async Task<Guid> CreateSession(HttpClient client)
    {
        using var response = await client.PostAsJsonAsync("/api/v1/sessions", new { name = "Sprint 1" });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }
}
