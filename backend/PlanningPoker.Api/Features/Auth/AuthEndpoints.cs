using System.Net.Mail;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Npgsql;
using PlanningPoker.Api.Contracts;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Auth;

public record LoginRequest(string Email, string Password);
public record RefreshRequest(string RefreshToken);
public record UserResponse(Guid Id, string DisplayName, string Email);

public static class AuthEndpoints
{
    public static RouteGroupBuilder MapAuthEndpoints(this RouteGroupBuilder group)
    {
        group.MapPost("/register", Register).RequireRateLimiting("auth");
        group.MapPost("/login", Login).RequireRateLimiting("auth");
        group.MapPost("/refresh", Refresh).RequireRateLimiting("auth");
        group.MapGet("/me", async (ClaimsPrincipal principal, AppDbContext db, CancellationToken ct) =>
        {
            var id = Guid.Parse(principal.FindFirstValue(ClaimTypes.NameIdentifier)!);
            var user = await db.Users.FindAsync([id], ct);
            return user is null ? Results.Unauthorized() : Results.Ok(ToResponse(user));
        }).RequireAuthorization("HostAccount");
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
        return SignIn(user);
    }

    private static async Task<IResult> Refresh(RefreshRequest request, AppDbContext db,
        IOptionsMonitor<BearerTokenOptions> options, TimeProvider clock, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(request.RefreshToken) || request.RefreshToken.Length > 8192)
            return Results.Unauthorized();
        byte[] tokenBytes;
        try
        {
            tokenBytes = WebEncoders.Base64UrlDecode(request.RefreshToken);
        }
        catch (FormatException)
        {
            return Results.Unauthorized();
        }
        var canonicalToken = WebEncoders.Base64UrlEncode(tokenBytes);
        if (!string.Equals(request.RefreshToken, canonicalToken, StringComparison.Ordinal))
            return Results.Unauthorized();
        var protector = options.Get(BearerTokenDefaults.AuthenticationScheme).RefreshTokenProtector;
        var ticket = protector.Unprotect(request.RefreshToken);
        var now = clock.GetUtcNow();
        if (ticket?.Properties.ExpiresUtc is not { } expiration || expiration <= now ||
            !Guid.TryParse(ticket.Principal.FindFirstValue(ClaimTypes.NameIdentifier), out var id))
            return Results.Unauthorized();
        var user = await db.Users.FindAsync([id], ct);
        if (user is null) return Results.Unauthorized();

        var hash = Convert.ToHexString(SHA256.HashData(tokenBytes));
        // Existing consumption records used the encoded token issued by the server.
        var legacyHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonicalToken)));
        // The unique key gives a single winner even when the same token reaches two replicas.
        var consumed = await db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO "UsedRefreshTokens" ("Id", "ExpiresAt")
            SELECT {hash}, {expiration}
            WHERE NOT EXISTS (SELECT 1 FROM "UsedRefreshTokens" WHERE "Id" = {legacyHash})
            ON CONFLICT DO NOTHING
            """, ct);
        return consumed == 1 ? SignIn(user) : Results.Unauthorized();
    }

    private static IResult SignIn(User user)
    {
        var identity = new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(ClaimTypes.Name, user.DisplayName)], BearerTokenDefaults.AuthenticationScheme);
        return Results.SignIn(new ClaimsPrincipal(identity), authenticationScheme: BearerTokenDefaults.AuthenticationScheme);
    }

    private static UserResponse ToResponse(User user) => new(user.Id, user.DisplayName, user.Email);
}
