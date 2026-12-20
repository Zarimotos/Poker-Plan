using System.Security.Claims;
using System.Globalization;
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
        group.MapGet("/", List);
        group.MapGet("/{sessionId}", async (string sessionId, ClaimsPrincipal principal,
            SessionAccess access, CancellationToken ct) =>
        {
            if (!Guid.TryParse(sessionId, out var id) || id == Guid.Empty)
                throw new ApiException(400, "INVALID_SESSION_ID", "Укажите корректный UUID сессии.");
            return Results.Ok(await access.RequireOwner(id, principal, ct));
        });
        return group;
    }

    private static async Task<IResult> List(string? status, string? cursor, int? limit,
        ClaimsPrincipal principal, AppDbContext db, CancellationToken ct)
    {
        var pageSize = limit ?? 25;
        if (status is not (null or "all" or "active" or "completed") || pageSize is < 1 or > 100)
            throw new ApiException(400, "INVALID_SESSION_FILTER", "Допустимы status=all, active и completed, limit от 1 до 100.");
        var owner = Guid.Parse(principal.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var query = db.Sessions.AsNoTracking().Where(session => session.OwnerId == owner);
        query = status switch
        {
            "active" => query.Where(session => session.Status != SessionStatus.COMPLETED),
            "completed" => query.Where(session => session.Status == SessionStatus.COMPLETED),
            _ => query
        };
        if (cursor is not null)
        {
            var parts = cursor.Split('.');
            if (parts.Length != 2 || !long.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var ticks)
                || ticks >= DateTime.MaxValue.Ticks || !Guid.TryParseExact(parts[1], "N", out var id))
                throw new ApiException(400, "INVALID_CURSOR", "Некорректный курсор списка сессий.");
            var date = new DateTimeOffset(ticks, TimeSpan.Zero);
            query = query.Where(session => session.UpdatedAt < date ||
                session.UpdatedAt == date && session.Id.CompareTo(id) < 0);
        }
        var items = await query.OrderByDescending(session => session.UpdatedAt).ThenByDescending(session => session.Id)
            .Select(session => new
            {
                session.Id, session.Name, session.Status, session.CreatedAt, session.UpdatedAt,
                totalTasks = db.Tasks.Count(task => task.SessionId == session.Id),
                estimatedTasks = db.Tasks.Count(task => task.SessionId == session.Id && task.FinalStoryPoints != null)
            })
            .Take(pageSize + 1).ToListAsync(ct);
        string? nextCursor = null;
        if (items.Count > pageSize)
        {
            items.RemoveAt(pageSize);
            nextCursor = FormattableString.Invariant($"{items[^1].UpdatedAt.UtcTicks}.{items[^1].Id:N}");
        }
        return Results.Ok(new { items, nextCursor });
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

    internal static string? ReadCreationKey(HttpRequest request)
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
