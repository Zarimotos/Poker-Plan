using System.Security.Claims;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Sessions;

public record NewSessionRequest(string Name);

public static class SessionEndpoints
{
    public static RouteGroupBuilder MapSessionEndpoints(this RouteGroupBuilder group)
    {
        group.MapPost("/", async (NewSessionRequest request, ClaimsPrincipal principal,
            AppDbContext db, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(request.Name) || request.Name.Trim().Length > 100)
                throw new ApiException(400, "INVALID_SESSION_NAME", "Название сессии должно содержать от 1 до 100 символов.");
            var ownerId = Guid.Parse(principal.FindFirstValue(ClaimTypes.NameIdentifier)!);
            var user = await db.Users.FindAsync([ownerId], ct);
            if (user is null) return Results.Unauthorized();
            var now = DateTimeOffset.UtcNow;
            var session = new PokerSession { Id = Guid.NewGuid(), Name = request.Name.Trim(),
                HostName = user.DisplayName, OwnerId = ownerId, CreatedAt = now, UpdatedAt = now };
            db.Sessions.Add(session);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/v1/sessions/{session.Id}", session);
        });
        group.MapGet("/{sessionId:guid}", async (Guid sessionId, ClaimsPrincipal principal,
            SessionAccess access, CancellationToken ct) =>
            Results.Ok(await access.RequireOwner(sessionId, principal, ct)));
        return group;
    }
}
