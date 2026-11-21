using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Sessions;

public sealed class SessionAccess(AppDbContext db)
{
    public async Task<PokerSession> RequireOwner(Guid id, ClaimsPrincipal principal, CancellationToken ct)
    {
        var session = await db.Sessions.SingleOrDefaultAsync(session => session.Id == id, ct)
            ?? throw new ApiException(404, "SESSION_NOT_FOUND", "Сессия не найдена.");
        if (session.OwnerId?.ToString() != principal.FindFirstValue(ClaimTypes.NameIdentifier))
            throw new ApiException(403, "OWNER_REQUIRED", "Операция доступна только владельцу сессии.");
        return session;
    }
}
