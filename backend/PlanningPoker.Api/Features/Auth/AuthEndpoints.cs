using System.Net.Mail;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using PlanningPoker.Api.Contracts;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Auth;

public record LoginRequest(string Email, string Password);
public record UserResponse(Guid Id, string DisplayName, string Email);

public static class AuthEndpoints
{
    public static RouteGroupBuilder MapAuthEndpoints(this RouteGroupBuilder group)
    {
        group.MapPost("/register", Register).RequireRateLimiting("auth");
        group.MapPost("/login", Login).RequireRateLimiting("auth");
        group.MapGet("/me", async (ClaimsPrincipal principal, AppDbContext db, CancellationToken ct) =>
        {
            var id = Guid.Parse(principal.FindFirstValue(ClaimTypes.NameIdentifier)!);
            var user = await db.Users.FindAsync([id], ct);
            return user is null ? Results.Unauthorized() : Results.Ok(ToResponse(user));
        }).RequireAuthorization();
        return group;
    }

    private static async Task<IResult> Register(RegisterRequest request, AppDbContext db,
        IPasswordHasher<User> hasher, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.DisplayName) || request.DisplayName.Trim().Length > 100
            || string.IsNullOrWhiteSpace(request.Email) || request.Email.Length > 254
            || !MailAddress.TryCreate(request.Email.Trim(), out var address)
            || address.Address != request.Email.Trim()
            || string.IsNullOrWhiteSpace(request.Password) || request.Password.Length is < 8 or > 128)
            throw new ApiException(400, "VALIDATION_ERROR", "Укажите имя до 100 символов, корректный email и пароль от 8 до 128 символов.");
        var email = request.Email.Trim().ToLowerInvariant();
        var user = new User { Id = Guid.NewGuid(), DisplayName = request.DisplayName.Trim(),
            Email = email, PasswordHash = string.Empty };
        user.PasswordHash = hasher.HashPassword(user, request.Password);
        db.Users.Add(user);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_Users_Email" })
        {
            throw new ApiException(409, "EMAIL_EXISTS", "Пользователь уже был зарегистрирован.");
        }
        return Results.Ok(ToResponse(user));
    }

    private static async Task<IResult> Login(LoginRequest request, AppDbContext db,
        IPasswordHasher<User> hasher, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Email) || string.IsNullOrWhiteSpace(request.Password)
            || request.Email.Length > 254 || request.Password.Length > 128) return Results.Unauthorized();
        var email = request.Email.Trim().ToLowerInvariant();
        var user = await db.Users.SingleOrDefaultAsync(user => user.Email == email, ct);
        if (user is null) return Results.Unauthorized();
        var verification = hasher.VerifyHashedPassword(user, user.PasswordHash, request.Password);
        if (verification == PasswordVerificationResult.Failed) return Results.Unauthorized();
        if (verification == PasswordVerificationResult.SuccessRehashNeeded)
        {
            user.PasswordHash = hasher.HashPassword(user, request.Password);
            await db.SaveChangesAsync(ct);
        }
        var identity = new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(ClaimTypes.Name, user.DisplayName)], BearerTokenDefaults.AuthenticationScheme);
        return Results.SignIn(new ClaimsPrincipal(identity), authenticationScheme: BearerTokenDefaults.AuthenticationScheme);
    }

    private static UserResponse ToResponse(User user) => new(user.Id, user.DisplayName, user.Email);
}
