using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Sessions;

public sealed class SessionAccess(AppDbContext db)
{
    // Must be called inside a transaction. All writes for a session take this lock.
    public async Task<PokerSession> LockOwner(Guid id, ClaimsPrincipal principal, CancellationToken ct)
    {
        var session = await Lock(id, ct);
        if (session.OwnerId is not { } owner || owner.ToString() != principal.FindFirstValue(ClaimTypes.NameIdentifier))
            throw new ApiException(403, "OWNER_REQUIRED", "Операция доступна только владельцу сессии.");
        return session;
    }

    public async Task<PokerSession> Lock(Guid id, CancellationToken ct)
    {
        var session = await db.Sessions.FromSqlInterpolated($"SELECT * FROM \"Sessions\" WHERE \"Id\" = {id} FOR UPDATE")
            .SingleOrDefaultAsync(ct) ?? throw new ApiException(404, "SESSION_NOT_FOUND", "Сессия не найдена.");
        await db.Entry(session).ReloadAsync(ct);
        return session;
    }

    public async Task<PokerSession> RequireOwner(Guid id, ClaimsPrincipal principal, CancellationToken ct)
    {
        var session = await db.Sessions.SingleOrDefaultAsync(session => session.Id == id, ct)
            ?? throw new ApiException(404, "SESSION_NOT_FOUND", "Сессия не найдена.");
        if (session.OwnerId is not { } owner || owner.ToString() != principal.FindFirstValue(ClaimTypes.NameIdentifier))
            throw new ApiException(403, "OWNER_REQUIRED", "Операция доступна только владельцу сессии.");
        return session;
    }
}
