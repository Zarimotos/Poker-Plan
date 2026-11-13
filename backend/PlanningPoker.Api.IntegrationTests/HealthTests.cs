using System.Net;
using Microsoft.AspNetCore.Mvc.Testing;

namespace PlanningPoker.Api.IntegrationTests;

public class HealthTests
{
    [Fact]
    public async Task GetHealth_ReturnsOkAndHealthy()
    {
        using var webApplicationFactory = new WebApplicationFactory<Program>();
        using var client = webApplicationFactory.CreateClient();
        using var response = await client.GetAsync("/health");
        var responseBody = await response.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("Healthy!", responseBody);
    }
}