using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PlanningPoker.Api.Contracts;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.IntegrationTests;

public class RegistrationTests(TestApiFactory factory) : IClassFixture<TestApiFactory>
{
    [Fact]
    public async Task Register_ValidRequest_PersistsUserAndReturnsOnlyPublicFields()
    {
        using var client = factory.CreateClient();
        var email = $"{Guid.NewGuid():N}@example.com";
        var request = new RegisterRequest(" Alice ", $" {email.ToUpperInvariant()} ", "Test-password-123!");

        using var response = await client.PostAsJsonAsync("/auth/register", request);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(new[] { "displayName", "email", "id" },
            body.EnumerateObject().Select(property => property.Name).OrderBy(name => name).ToArray());
        Assert.Equal("Alice", body.GetProperty("displayName").GetString());
        Assert.Equal(email, body.GetProperty("email").GetString());

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var user = await db.Users.SingleAsync(user => user.Email == email);
        Assert.Equal(user.Id, body.GetProperty("id").GetGuid());
        Assert.NotEqual(Guid.Empty, user.Id);
        Assert.Equal("Alice", user.DisplayName);
        Assert.NotEqual(request.Password, user.PasswordHash);
        var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher<User>>();
        Assert.NotEqual(PasswordVerificationResult.Failed,
            hasher.VerifyHashedPassword(user, user.PasswordHash, request.Password));
    }

    [Fact]
    public async Task Register_DuplicateNormalizedEmail_ReturnsConflictAndKeepsOneUser()
    {
        using var client = factory.CreateClient();
        var email = $"{Guid.NewGuid():N}@example.com";
        var request = new RegisterRequest("Alice", email, "Test-password-123!");
        using var first = await client.PostAsJsonAsync("/auth/register", request);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);

        using var duplicate = await client.PostAsJsonAsync("/auth/register",
            request with { Email = $" {email.ToUpperInvariant()} " });

        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(1, await db.Users.CountAsync(user => user.Email == email));
    }

    [Theory]
    [InlineData(" ", "valid@example.com", "password")]
    [InlineData("Alice", " ", "password")]
    [InlineData("Alice", "valid@example.com", " ")]
    public async Task Register_BlankRequiredField_ReturnsBadRequestWithoutSavingUser(
        string displayName, string email, string password)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var countBefore = await db.Users.CountAsync();
        using var client = factory.CreateClient();

        using var response = await client.PostAsJsonAsync("/auth/register",
            new RegisterRequest(displayName, email, password));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(countBefore, await db.Users.CountAsync());
    }
}
