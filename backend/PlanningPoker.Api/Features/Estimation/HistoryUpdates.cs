using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Features.Collaboration;
using PlanningPoker.Api.Features.Import;
using PlanningPoker.Api.Features.Sessions;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Estimation;

internal sealed record HistoryStatus(string Status, long Version, long Revision, string? ErrorCode,
    DateTimeOffset? PendingUntil, bool CanUpload, bool CanDelete)
{
    public static HistoryStatus From(PokerSession session, DateTimeOffset now, bool isHost)
    {
        var pending = session.HistoryPendingUntil > now;
        var error = session.HistoryPendingUntil <= now ? "HISTORY_UPDATE_EXPIRED" : session.HistoryErrorCode;
        var status = pending ? "updating" : error is not null ? "error"
            : session.HistoryVersion == 0 ? "unavailable" : "ready";
        var canUpload = isHost && session.Status != SessionStatus.COMPLETED && !pending;
        return new HistoryStatus(status, session.HistoryVersion, session.HistoryRevision, error,
            pending ? session.HistoryPendingUntil : null, canUpload,
            canUpload && session.Status != SessionStatus.IN_PROGRESS && session.HistoryVersion > 0);
    }
}

internal sealed class HistoryUpdates(AppDbContext db, SessionAccess access, SessionChanges changes,
    TimeProvider clock, IOptions<CsvOptions> options, ILogger<HistoryUpdates> logger)
{
    public static ApiException Changed() =>
        new(409, "HISTORY_CHANGED", "История изменилась. Обновите состояние сессии.");

    public async Task<long> Begin(Guid sessionId, ClaimsPrincipal host, long? expectedVersion, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, host, ct);
        if (session.Status == SessionStatus.COMPLETED)
            throw new ApiException(409, "HISTORY_LOCKED", "В завершённой сессии история недоступна для изменений.");
        RequireIdle(session, expectedVersion);

        // Publish the attempt before reading the body. Voting takes the same lock only for short writes.
        session.HistoryErrorCode = null;
        session.HistoryPendingUntil = clock.GetUtcNow().AddSeconds(options.Value.TimeoutSeconds);
        Advance(session);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await changes.Publish(session);
        return session.HistoryRevision;
    }

    public async Task<PokerSession> Accept(Guid sessionId, long attempt, string data, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.Lock(sessionId, ct);
        if (session.HistoryRevision != attempt || session.HistoryPendingUntil is null
            || session.HistoryPendingUntil <= clock.GetUtcNow() || session.Status == SessionStatus.COMPLETED)
            throw Changed();

        var existing = await db.History.FindAsync([sessionId], ct);
        if (existing is null) db.History.Add(new SessionHistory { SessionId = sessionId, DataJson = data });
        else existing.DataJson = data;
        session.HistoryPendingUntil = null;
        Advance(session);
        session.HistoryVersion = session.HistoryRevision;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await changes.Publish(session);
        return session;
    }

    public async Task Reject(Guid sessionId, long attempt, string code)
    {
        // The request may already be cancelled. A deadline also bounds the pending state after a process restart.
        using var cleanup = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        try
        {
            db.ChangeTracker.Clear();
            await using var tx = await db.Database.BeginTransactionAsync(cleanup.Token);
            var session = await access.Lock(sessionId, cleanup.Token);
            if (session.HistoryRevision != attempt || session.HistoryPendingUntil is null) return;
            session.HistoryPendingUntil = null;
            session.HistoryErrorCode = code;
            Advance(session);
            await db.SaveChangesAsync(cleanup.Token);
            await tx.CommitAsync(cleanup.Token);
            await changes.Publish(session);
        }
        catch (Exception error)
        {
            logger.LogWarning(error, "Unable to record history failure for session {SessionId}, attempt {Attempt}", sessionId, attempt);
        }
    }

    public async Task Delete(Guid sessionId, ClaimsPrincipal host, long? expectedVersion, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, host, ct);
        if (session.Status is not (SessionStatus.CREATED or SessionStatus.TASKS_IMPORTED))
            throw new ApiException(409, "HISTORY_LOCKED", "Удаление истории доступно до начала оценивания.");
        RequireIdle(session, expectedVersion);
        if (session.HistoryVersion == 0 && session.HistoryErrorCode is null && session.HistoryPendingUntil is null) return;

        await db.History.Where(item => item.SessionId == sessionId).ExecuteDeleteAsync(ct);
        session.HistoryVersion = 0;
        session.HistoryPendingUntil = null;
        session.HistoryErrorCode = null;
        Advance(session);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await changes.Publish(session);
    }

    private void RequireIdle(PokerSession session, long? expectedVersion)
    {
        if (expectedVersion.HasValue && expectedVersion.Value != session.HistoryVersion) throw Changed();
        if (session.HistoryPendingUntil > clock.GetUtcNow())
            throw new ApiException(409, "HISTORY_UPDATING", "Дождитесь окончания загрузки истории.");
    }

    private static void Advance(PokerSession session)
    {
        SessionChanges.Advance(session);
        session.HistoryRevision = session.Revision;
    }
}
