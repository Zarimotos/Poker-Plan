using Microsoft.AspNetCore.Hosting;
using System.Net;
using Microsoft.AspNetCore.Mvc.Testing;

namespace PlanningPoker.Api.IntegrationTests;

public class HealthTests
{
    [Fact]
    public async Task GetHealth_ReturnsOkAndHealthy()
    {
        using var webApplicationFactory = new WebApplicationFactory<Program>();
        using var configuredFactory = webApplicationFactory.WithWebHostBuilder(builder =>
            builder.UseSetting("ConnectionStrings:DefaultConnection",
                "Host=localhost;Database=health_check_unused"));
        using var client = configuredFactory.CreateClient();
        using var response = await client.GetAsync("/health");
        var responseBody = await response.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("Healthy!", responseBody);
    }
}

