using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Collaboration;

public sealed class SessionHub(AppDbContext db) : Hub
{
    public async Task Subscribe(Guid sessionId)
    {
        var session = await db.Sessions.AsNoTracking().SingleOrDefaultAsync(
            item => item.Id == sessionId, Context.ConnectionAborted);
        if (session is null || !RoomAccess.CanRead(session, Context.User!))
            throw new HubException("MEMBERSHIP_REQUIRED");
        await Groups.AddToGroupAsync(Context.ConnectionId, sessionId.ToString(), Context.ConnectionAborted);
    }
}

public sealed class SessionChanges(IHubContext<SessionHub> hub, ILogger<SessionChanges> logger)
{
    public static void Advance(PokerSession session)
    {
        session.Revision++;
        session.UpdatedAt = DateTimeOffset.UtcNow;
    }

    public async Task Publish(PokerSession session)
    {
        try
        {
            await hub.Clients.Group(session.Id.ToString()).SendAsync(
                "SessionChanged", new { sessionId = session.Id, session.Revision });
        }
        catch (Exception error)
        {
            logger.LogWarning(error, "Unable to deliver session revision {Revision} for {SessionId}", session.Revision, session.Id);
        }
    }
}

internal static class RoomAccess
{
    internal const string GuestId = "participant_id";
    internal const string GuestSession = "participant_session";

    public static bool IsHost(PokerSession session, ClaimsPrincipal principal) =>
        session.OwnerId is { } owner && principal.FindFirstValue(ClaimTypes.NameIdentifier) == owner.ToString();

    public static Guid? ParticipantId(PokerSession session, ClaimsPrincipal principal) =>
        principal.FindFirstValue(GuestSession) == session.Id.ToString() &&
        Guid.TryParse(principal.FindFirstValue(GuestId), out var participant) ? participant : null;

    public static bool CanRead(PokerSession session, ClaimsPrincipal principal) =>
        IsHost(session, principal) || ParticipantId(session, principal).HasValue;

    public static Guid RequireMember(PokerSession session, ClaimsPrincipal principal) =>
        IsHost(session, principal) ? session.OwnerId!.Value : ParticipantId(session, principal)
            ?? throw new ApiException(403, "MEMBERSHIP_REQUIRED", "Доступно только участникам сессии.");
}
