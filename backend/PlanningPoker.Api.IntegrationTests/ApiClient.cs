using System.Net;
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

    public static async Task<HttpClient> Join(TestApiFactory factory, HttpClient owner, Guid sessionId)
    {
        using var invitation = await owner.PostAsync($"/api/v1/sessions/{sessionId}/invitations", null);
        invitation.EnsureSuccessStatusCode();
        var invite = await invitation.Content.ReadFromJsonAsync<JsonElement>();
        var guest = factory.CreateClient();
        using var joined = await guest.PostAsJsonAsync("/api/v1/sessions/join",
            new { inviteCode = invite.GetProperty("inviteCode").GetString(), displayName = "Guest" });
        joined.EnsureSuccessStatusCode();
        var body = await joined.Content.ReadFromJsonAsync<JsonElement>();
        guest.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body.GetProperty("participantToken").GetString());
        return guest;
    }

    public static async Task<JsonElement> ReadSuccess(Task<HttpResponseMessage> request)
    {
        using var response = await request;
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    public static async Task<HttpResponseMessage> PutHistory(HttpClient client, string path, string csv)
    {
        using var form = new MultipartFormDataContent();
        form.Add(new StringContent(csv), "file", "history.csv");
        return await client.PutAsync(path, form);
    }

    public static async Task AssertError(Task<HttpResponseMessage> request, HttpStatusCode expected, string code)
    {
        using var response = await request;
        Assert.Equal(expected, response.StatusCode);
        Assert.Equal(code, (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }
}
