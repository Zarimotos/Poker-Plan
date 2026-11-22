using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Sessions;

public record NewSessionRequest(string Name);

public static class SessionEndpoints
{
    public static RouteGroupBuilder MapSessionEndpoints(this RouteGroupBuilder group)
    {
        group.MapPost("/", Create);
        group.MapGet("/{sessionId}", async (string sessionId, ClaimsPrincipal principal,
            SessionAccess access, CancellationToken ct) =>
        {
            if (!Guid.TryParse(sessionId, out var id) || id == Guid.Empty)
                throw new ApiException(400, "INVALID_SESSION_ID", "Укажите корректный UUID сессии.");
            return Results.Ok(await access.RequireOwner(id, principal, ct));
        });
        return group;
    }

    private static async Task<IResult> Create(NewSessionRequest request, HttpContext context,
        AppDbContext db, CancellationToken ct)
    {
        var name = request.Name?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > 100)
            throw new ApiException(400, "INVALID_SESSION_NAME", "Название сессии должно содержать от 1 до 100 символов.");

        var key = ReadCreationKey(context.Request);
        var ownerId = Guid.Parse(context.User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var user = await db.Users.FindAsync([ownerId], ct);
        if (user is null) return Results.Unauthorized();

        var now = DateTimeOffset.UtcNow;
        var session = new PokerSession
        {
            Id = Guid.NewGuid(), Name = name, HostName = user.DisplayName, OwnerId = ownerId,
            CreationKey = key, CreatedAt = now, UpdatedAt = now
        };
        db.Sessions.Add(session);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (key is not null && error.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "UX_Sessions_Owner_CreationKey" })
        {
            var existing = await db.Sessions.AsNoTracking()
                .SingleAsync(item => item.OwnerId == ownerId && item.CreationKey == key, ct);
            if (!string.Equals(existing.Name, name, StringComparison.Ordinal))
                throw new ApiException(409, "IDEMPOTENCY_KEY_REUSED", "Этот ключ уже использован для другого запроса.");
            return Results.Created($"/api/v1/sessions/{existing.Id}", existing);
        }
        return Results.Created($"/api/v1/sessions/{session.Id}", session);
    }

    private static string? ReadCreationKey(HttpRequest request)
    {
        if (!request.Headers.TryGetValue("Idempotency-Key", out var values))
            return null;
        var key = values.Count == 1 ? values[0] : null;
        if (key is null || key.Length is < 1 or > 128 || key.Any(character =>
                !char.IsAsciiLetterOrDigit(character) && character is not ('-' or '_' or '.')))
            throw new ApiException(400, "INVALID_IDEMPOTENCY_KEY", "Передайте один ключ из 1–128 букв ASCII, цифр, дефисов, подчёркиваний или точек.");
        return key;
    }
}
