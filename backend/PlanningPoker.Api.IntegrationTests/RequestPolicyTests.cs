using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace PlanningPoker.Api.IntegrationTests;

public class RequestPolicyTests
{
    [Fact]
    public async Task Authentication_RateLimitIsSharedAcrossRouteAliases()
    {
        using var factory = CreateFactory();
        using var client = factory.CreateClient();
        for (var index = 0; index < 20; index++)
        {
            var path = index % 2 == 0 ? "/auth/login" : "/api/v1/auth/login";
            using var response = await client.PostAsJsonAsync(path, new { email = "", password = "" });
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        }
        using var rejected = await client.PostAsJsonAsync("/api/v1/auth/login", new { email = "", password = "" });
        Assert.Equal(HttpStatusCode.TooManyRequests, rejected.StatusCode);
    }

    [Theory]
    [InlineData("http://localhost:5173", true)]
    [InlineData("http://localhost:6000", false)]
    public async Task Cors_GrantsAccessOnlyToConfiguredOrigins(string origin, bool allowed)
    {
        using var factory = CreateFactory();
        using var client = factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Options, "/api/v1/sessions");
        request.Headers.Add("Origin", origin);
        request.Headers.Add("Access-Control-Request-Method", "POST");
        request.Headers.Add("Access-Control-Request-Headers", "authorization,content-type");
        using var response = await client.SendAsync(request);
        Assert.Equal(allowed, response.Headers.Contains("Access-Control-Allow-Origin"));
        if (allowed) Assert.Equal(origin, response.Headers.GetValues("Access-Control-Allow-Origin").Single());
    }

    private static WebApplicationFactory<Program> CreateFactory()
    {
        return new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("ConnectionStrings:DefaultConnection", "Host=localhost;Database=unused");
            builder.UseSetting("Cors:AllowedOrigins:0", "http://localhost:5173");
        });
    }
}
