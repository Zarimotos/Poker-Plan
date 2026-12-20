using System.Data;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Npgsql;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Features.Estimation;
using PlanningPoker.Api.Features.Sessions;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Collaboration;

internal static class CollaborationEndpoints
{
    public sealed record JoinRequest(string? InviteCode, string DisplayName, Guid? JoinAttemptId = null, string? InviteToken = null);
    public sealed record PreviewInvitationRequest(string? InviteCode, string? InviteToken);
    public sealed record OpenRoundRequest(Guid TaskId, long? ExpectedRevision = null);
    public sealed record CommentRequest(string Text);

    public static void MapCollaboration(this RouteGroupBuilder group)
    {
        group.MapPost("/join", Join).AllowAnonymous().RequireRateLimiting("invitation");
        group.MapPost("/join/preview", PreviewInvitation).AllowAnonymous().RequireRateLimiting("invitation");
        group.MapPost("/{sessionId:guid}/invitations", Invite);
        group.MapGet("/{sessionId:guid}/state", Snapshot);
        group.MapPost("/{sessionId:guid}/rounds", Open);
        group.MapPut("/{sessionId:guid}/rounds/{roundId:guid}/vote", Vote);
        group.MapPost("/{sessionId:guid}/rounds/{roundId:guid}/reveal", Reveal);
        group.MapPost("/{sessionId:guid}/rounds/{roundId:guid}/finalize", FinalizeRound);
        group.MapGet("/{sessionId:guid}/tasks/{taskId:guid}/comments", ReadComments);
        group.MapPost("/{sessionId:guid}/tasks/{taskId:guid}/comments", Comment);
    }

    private static async Task<IResult> Invite(Guid sessionId, ClaimsPrincipal principal,
        SessionAccess access, AppDbContext db, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        EnsureOpen(session);
        var state = await LoadState(db, sessionId, ct);
        state.InviteCode ??= Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
        for (var attempt = 0; ; attempt++)
        {
            state.ShortCode ??= RandomNumberGenerator.GetString("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 6);
            try
            {
                await db.SaveChangesAsync(ct);
                break;
            }
            catch (DbUpdateException error) when (attempt < 9 && error.InnerException is PostgresException
                { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_Collaboration_ShortCode" })
            {
                state.ShortCode = null;
            }
        }
        await tx.CommitAsync(ct);
        return Results.Ok(new { inviteCode = state.ShortCode, invitePath = $"/join/{state.InviteCode}" });
    }

    private static async Task<IResult> PreviewInvitation(PreviewInvitationRequest request, AppDbContext db, CancellationToken ct)
    {
        var (code, shortCode) = ReadInvitation(request.InviteCode, request.InviteToken);
        var preview = await (from state in LookupInvitation(db, code, shortCode)
            join session in db.Sessions.AsNoTracking() on state.SessionId equals session.Id
            where session.Status != SessionStatus.COMPLETED
            select new { sessionName = session.Name, hostName = session.HostName, session.Status, inviteToken = state.InviteCode })
            .SingleOrDefaultAsync(ct) ?? throw InvalidInvite();
        return Results.Ok(preview);
    }

    private static async Task<IResult> Join(JoinRequest request, SessionAccess access, AppDbContext db,
        SessionChanges changes, IOptionsMonitor<BearerTokenOptions> options, TimeProvider clock, CancellationToken ct)
    {
        var name = request.DisplayName?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > 100 || name.Contains('\0'))
            throw new ApiException(400, "INVALID_DISPLAY_NAME", "Укажите имя длиной от 1 до 100 символов без нулевых символов.");
        if (request.JoinAttemptId is { } attemptId && attemptId.Version != 4)
            throw new ApiException(400, "INVALID_JOIN_ATTEMPT", "Для попытки входа требуется случайный UUID v4.");
        var (code, shortCode) = ReadInvitation(request.InviteCode, request.InviteToken);
        var attemptHash = request.JoinAttemptId is { } key ? Convert.ToHexString(SHA256.HashData(key.ToByteArray())) : null;
        var binding = attemptHash is null ? null : await db.GuestJoinAttempts.AsNoTracking()
            .SingleOrDefaultAsync(attempt => attempt.Id == attemptHash, ct);
        var invitations = binding is null ? LookupInvitation(db, code, shortCode) :
            db.Collaboration.AsNoTracking().Where(state => state.SessionId == binding.SessionId
                && (shortCode ? binding.ShortCode == code : state.InviteCode == code));
        var invitation = await invitations.SingleOrDefaultAsync(ct)
            ?? throw InvalidInvite();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.Lock(invitation.SessionId, ct);
        var state = await LoadState(db, session.Id, ct);
        var room = ReadRoom(state);
        var now = clock.GetUtcNow();
        var participant = attemptHash is null ? null : room.Participants.SingleOrDefault(person => person.JoinAttemptHash == attemptHash);
        var joined = participant is null;
        if (participant is null)
        {
            if (shortCode && state.ShortCode != code) throw InvalidInvite();
            EnsureOpen(session);
            if (room.Participants.Count >= 100)
                throw new ApiException(409, "SESSION_FULL", "Достигнут лимит участников сессии.");
            participant = new Participant(Guid.NewGuid(), name, attemptHash, now.AddDays(7));
            if (attemptHash is not null)
            {
                var accepted = await db.Database.ExecuteSqlInterpolatedAsync(
                    $"""
                    INSERT INTO "GuestJoinAttempts" ("Id", "SessionId", "ShortCode")
                    VALUES ({attemptHash}, {session.Id}, {(shortCode ? code : null)})
                    ON CONFLICT DO NOTHING
                    """, ct);
                if (accepted != 1)
                    throw new ApiException(409, "JOIN_ATTEMPT_REUSED", "Создайте новую попытку подключения.");
            }
            room.Participants.Add(participant);
            await Save(db, state, room, session, ct);
        }
        else if (participant.DisplayName != name || participant.ExpiresAt <= now)
        {
            throw new ApiException(409, "JOIN_ATTEMPT_REUSED", "Создайте новую попытку подключения.");
        }
        await tx.CommitAsync(ct);
        if (joined) await changes.Publish(session);

        var identity = new ClaimsIdentity([
            new Claim(RoomAccess.GuestId, participant.Id.ToString()),
            new Claim(RoomAccess.GuestSession, session.Id.ToString())
        ], BearerTokenDefaults.AuthenticationScheme);
        var expiration = participant.ExpiresAt!.Value;
        var expiresIn = (int)Math.Max(0, Math.Ceiling((expiration - clock.GetUtcNow()).TotalSeconds));
        var properties = new AuthenticationProperties { ExpiresUtc = expiration };
        var ticket = new AuthenticationTicket(new ClaimsPrincipal(identity), properties,
            BearerTokenDefaults.AuthenticationScheme + ":AccessToken");
        var participantToken = options.Get(BearerTokenDefaults.AuthenticationScheme).BearerTokenProtector.Protect(ticket);
        return Results.Ok(new { sessionId = session.Id, participantId = participant.Id, participantToken, expiresIn });
    }

    private static (string Code, bool Short) ReadInvitation(string? inviteCode, string? inviteToken)
    {
        if ((inviteCode is null) == (inviteToken is null)) throw InvalidInvite();
        var code = (inviteCode ?? inviteToken!).Trim().ToUpperInvariant();
        if (inviteToken is null && code.Length == 7 && code[3] == '-') code = code.Remove(3, 1);
        if (inviteToken is null && code.Length == 6 && code.All(char.IsAsciiLetterUpper)) return (code, true);
        if (code.Length == 32 && code.All(char.IsAsciiHexDigit)) return (code, false);
        throw InvalidInvite();
    }

    private static IQueryable<CollaborationState> LookupInvitation(AppDbContext db, string code, bool shortCode) =>
        db.Collaboration.AsNoTracking().Where(state => shortCode ? state.ShortCode == code : state.InviteCode == code);

    private static async Task<IResult> Snapshot(Guid sessionId, ClaimsPrincipal principal,
        AppDbContext db, TimeProvider clock, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var session = await ReadSession(db, sessionId, ct);
        var actor = RoomAccess.RequireMember(session, principal);
        var state = await db.Collaboration.AsNoTracking().SingleOrDefaultAsync(item => item.SessionId == sessionId, ct);
        var room = ReadRoom(state);
        var current = session.Status == SessionStatus.IN_PROGRESS ? await CurrentTask(db, sessionId, ct) : null;
        var round = current is null ? null : room.Rounds.SingleOrDefault(candidate => candidate.TaskId == current.Id);
        var lastCompletedRound = room.Rounds.LastOrDefault(candidate => candidate.Phase == "FINALIZED");
        var isHost = RoomAccess.IsHost(session, principal);
        var currentId = current?.Id;
        var tasks = await db.Tasks.Where(task => task.SessionId == sessionId).OrderBy(task => task.Position)
            .Select(task => new
            {
                task.Id, task.ExternalId, task.Title, task.Position, task.IsManual, task.WasSkipped,
                task.FinalStoryPoints,
                status = TaskResponse.StatusFor(task.Id, task.FinalStoryPoints, currentId)
            }).ToListAsync(ct);
        var progress = new { totalTasks = tasks.Count, estimatedTasks = tasks.Count(task => task.FinalStoryPoints.HasValue) };
        var participants = room.Participants.Prepend(new Participant(session.OwnerId!.Value, session.HostName))
            .Select(person => new { person.Id, person.DisplayName, role = person.Id == session.OwnerId ? "HOST" : "PARTICIPANT",
                hasVoted = round?.Votes.ContainsKey(person.Id) == true }).ToArray();
        var visibleVotes = round is { Phase: not "VOTING" }
            ? round.Votes.Select(vote => new { participantId = vote.Key, storyPoints = vote.Value }).ToArray()
            : null;
        await tx.CommitAsync(ct);
        return Results.Ok(new
        {
            sessionId, session.Revision, sessionName = session.Name, status = session.Status,
            role = isHost ? "HOST" : "PARTICIPANT", participantId = actor,
            host = new { id = session.OwnerId, displayName = session.HostName },
            progress, tasks,
            queue = QueueAvailability.For(session.Status, progress.totalTasks, progress.estimatedTasks, isHost),
            history = HistoryStatus.From(session, clock.GetUtcNow(), isHost),
            currentTask = current is null ? null : TaskResponse.From(current, current.Id),
            canOpenRound = isHost && current is not null && round is null,
            lastCompletedRound = lastCompletedRound is null ? null : new
            {
                lastCompletedRound.Id, lastCompletedRound.TaskId, lastCompletedRound.Phase, lastCompletedRound.FinalStoryPoints
            },
            storyPointScale = EstimationEndpoints.StoryPointScale,
            participants,
            round = round is null ? null : new { round.Id, round.TaskId, round.Phase,
                ownVote = round.Votes.TryGetValue(actor, out var own) ? own : (decimal?)null,
                votes = visibleVotes,
                statistics = visibleVotes is { Length: > 0 } ? new
                {
                    voteCount = visibleVotes.Length,
                    min = visibleVotes.Min(vote => vote.storyPoints),
                    max = visibleVotes.Max(vote => vote.storyPoints),
                    average = visibleVotes.Average(vote => vote.storyPoints)
                } : null,
                round.FinalStoryPoints }
        });
    }

    private static async Task<IResult> Open(Guid sessionId, OpenRoundRequest request, ClaimsPrincipal principal,
        SessionAccess access, AppDbContext db, SessionChanges changes, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        var state = await LoadState(db, sessionId, ct);
        var room = ReadRoom(state);
        var previous = room.Rounds.SingleOrDefault(round => round.TaskId == request.TaskId);
        if (previous is not null) return Results.Ok(new { roundId = previous.Id, session.Revision });
        var current = session.Status == SessionStatus.IN_PROGRESS ? await CurrentTask(db, sessionId, ct) : null;
        if (current is null || current.Id != request.TaskId)
            throw new ApiException(409, "TASK_NOT_CURRENT", "Раунд можно открыть для текущей задачи.");
        QueueManagement.CheckTurn(session, current, request.ExpectedRevision);
        var round = new Round(Guid.NewGuid(), current.Id, []);
        room.Rounds.Add(round);
        await Save(db, state, room, session, ct);
        await tx.CommitAsync(ct);
        await changes.Publish(session);
        return Results.Ok(new { roundId = round.Id, session.Revision });
    }

    private static async Task<IResult> Vote(Guid sessionId, Guid roundId, EstimateRequest request,
        ClaimsPrincipal principal, SessionAccess access, AppDbContext db, SessionChanges changes, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.Lock(sessionId, ct);
        var actor = RoomAccess.RequireMember(session, principal);
        var state = await LoadState(db, sessionId, ct);
        var room = ReadRoom(state);
        var round = FindRound(room, roundId);
        var points = ReadPoints(request);
        if (round.Votes.TryGetValue(actor, out var old))
        {
            if (old == points) return Results.Ok(new { ownVote = points, session.Revision });
            throw new ApiException(409, "VOTE_ALREADY_CAST", "Голос уже подтверждён.");
        }
        if (round.Phase != "VOTING") throw ClosedRound();
        round.Votes.Add(actor, points);
        await Save(db, state, room, session, ct);
        await tx.CommitAsync(ct);
        await changes.Publish(session);
        return Results.Ok(new { ownVote = points, session.Revision });
    }

    private static async Task<IResult> Reveal(Guid sessionId, Guid roundId, ClaimsPrincipal principal,
        SessionAccess access, AppDbContext db, SessionChanges changes, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        var state = await LoadState(db, sessionId, ct);
        var room = ReadRoom(state);
        var round = FindRound(room, roundId);
        if (round.Phase != "VOTING") return Results.Ok(new { round.Phase, session.Revision });
        if (round.Votes.Count == 0)
            throw new ApiException(409, "NO_VOTES", "Дождитесь хотя бы одного голоса.");
        round.Phase = "REVEALED";
        await Save(db, state, room, session, ct);
        await tx.CommitAsync(ct);
        await changes.Publish(session);
        return Results.Ok(new { round.Phase, session.Revision });
    }

    private static async Task<IResult> FinalizeRound(Guid sessionId, Guid roundId, EstimateRequest request,
        ClaimsPrincipal principal, SessionAccess access, AppDbContext db, SessionChanges changes, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        var state = await LoadState(db, sessionId, ct);
        var room = ReadRoom(state);
        var round = FindRound(room, roundId);
        var points = ReadPoints(request);
        if (round.Phase == "FINALIZED" && round.FinalStoryPoints == points)
            return Results.Ok(new { round.Phase, round.FinalStoryPoints, session.Revision });
        if (round.Phase != "REVEALED") throw ClosedRound();
        var task = await CurrentTask(db, sessionId, ct);
        if (task is null || task.Id != round.TaskId)
            throw new ApiException(409, "TASK_NOT_CURRENT", "Текущая задача изменилась.");
        task.FinalStoryPoints = points;
        task.UpdatedAt = DateTimeOffset.UtcNow;
        round.FinalStoryPoints = points;
        round.Phase = "FINALIZED";
        await Save(db, state, room, session, ct);
        await tx.CommitAsync(ct);
        await changes.Publish(session);
        return Results.Ok(new { round.Phase, round.FinalStoryPoints, session.Revision });
    }

    private static async Task<IResult> ReadComments(Guid sessionId, Guid taskId, ClaimsPrincipal principal,
        AppDbContext db, CancellationToken ct)
    {
        RoomAccess.RequireMember(await ReadSession(db, sessionId, ct), principal);
        await RequireTask(db, sessionId, taskId, ct);
        var state = await db.Collaboration.AsNoTracking().SingleOrDefaultAsync(item => item.SessionId == sessionId, ct);
        return Results.Ok(new { items = ReadRoom(state).Comments.Where(comment => comment.TaskId == taskId) });
    }

    private static async Task<IResult> Comment(Guid sessionId, Guid taskId, CommentRequest request,
        ClaimsPrincipal principal, SessionAccess access, AppDbContext db, SessionChanges changes, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.Lock(sessionId, ct);
        var actor = RoomAccess.RequireMember(session, principal);
        EnsureOpen(session);
        await RequireTask(db, sessionId, taskId, ct);
        var text = request.Text?.Trim();
        if (string.IsNullOrEmpty(text) || text.Length > 2000 || text.Contains('\0'))
            throw new ApiException(400, "INVALID_COMMENT", "Введите комментарий длиной от 1 до 2000 символов без нулевых символов.");
        var state = await LoadState(db, sessionId, ct);
        var room = ReadRoom(state);
        if (room.Comments.Count >= 1000)
            throw new ApiException(409, "COMMENT_LIMIT", "Достигнут лимит комментариев сессии.");
        var name = RoomAccess.IsHost(session, principal) ? session.HostName : room.Participants.Single(person => person.Id == actor).DisplayName;
        var comment = new TaskComment(Guid.NewGuid(), taskId, actor, name, text, DateTimeOffset.UtcNow);
        room.Comments.Add(comment);
        await Save(db, state, room, session, ct);
        await tx.CommitAsync(ct);
        await changes.Publish(session);
        return Results.Ok(comment);
    }

    public static async Task DiscardRound(AppDbContext db, Guid sessionId, Guid taskId, CancellationToken ct)
    {
        var state = await db.Collaboration.FindAsync([sessionId], ct);
        if (state is null) return;
        var room = ReadRoom(state);
        if (room.Rounds.RemoveAll(round => round.TaskId == taskId && round.Phase != "FINALIZED") > 0)
            state.DataJson = JsonSerializer.Serialize(room);
    }

    public static async Task<bool> HasOpenRound(AppDbContext db, Guid sessionId, CancellationToken ct)
    {
        var state = await db.Collaboration.FindAsync([sessionId], ct);
        return ReadRoom(state).Rounds.LastOrDefault() is { Phase: not "FINALIZED" };
    }

    private static async Task<CollaborationState> LoadState(AppDbContext db, Guid sessionId, CancellationToken ct)
    {
        var state = await db.Collaboration.FindAsync([sessionId], ct);
        if (state is not null) return state;
        state = new CollaborationState { SessionId = sessionId };
        db.Collaboration.Add(state);
        return state;
    }

    private static Room ReadRoom(CollaborationState? state) =>
        state is null ? new Room() : JsonSerializer.Deserialize<Room>(state.DataJson)!;

    private static async Task Save(AppDbContext db, CollaborationState state, Room room, PokerSession session, CancellationToken ct)
    {
        state.DataJson = JsonSerializer.Serialize(room);
        SessionChanges.Advance(session);
        await db.SaveChangesAsync(ct);
    }

    private static Task<SessionTask?> CurrentTask(AppDbContext db, Guid sessionId, CancellationToken ct) =>
        db.Tasks.Where(task => task.SessionId == sessionId && task.FinalStoryPoints == null)
            .OrderBy(task => task.Position).FirstOrDefaultAsync(ct);

    private static async Task<PokerSession> ReadSession(AppDbContext db, Guid sessionId, CancellationToken ct) =>
        await db.Sessions.AsNoTracking().SingleOrDefaultAsync(session => session.Id == sessionId, ct)
        ?? throw new ApiException(404, "SESSION_NOT_FOUND", "Сессия не найдена.");

    private static async Task RequireTask(AppDbContext db, Guid sessionId, Guid taskId, CancellationToken ct)
    {
        if (!await db.Tasks.AnyAsync(task => task.Id == taskId && task.SessionId == sessionId, ct))
            throw new ApiException(404, "TASK_NOT_FOUND", "Задача не найдена в этой сессии.");
    }

    private static decimal ReadPoints(EstimateRequest request) =>
        request.StoryPoints is { } points && EstimationEndpoints.StoryPointScale.Contains(points) ? points
        : throw new ApiException(400, "INVALID_STORY_POINTS", "Выберите числовое значение из шкалы SP.");

    private static Round FindRound(Room room, Guid id) =>
        room.Rounds.SingleOrDefault(round => round.Id == id)
        ?? throw new ApiException(409, "ROUND_CHANGED", "Раунд не найден. Обновите состояние сессии.");

    private static void EnsureOpen(PokerSession session)
    {
        if (session.Status == SessionStatus.COMPLETED)
            throw new ApiException(409, "SESSION_COMPLETED", "Сессия уже завершена.");
    }

    private static ApiException InvalidInvite() => new(404, "INVITE_INVALID", "Приглашение не найдено.");
    private static ApiException ClosedRound() => new(409, "ROUND_CLOSED", "Операция недоступна на текущей стадии раунда.");
}
