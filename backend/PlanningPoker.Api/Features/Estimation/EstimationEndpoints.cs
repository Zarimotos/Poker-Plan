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

public record EstimateRequest(decimal? StoryPoints);
public record TaskEstimateRequest(decimal? StoryPoints, long? ExpectedRevision = null);

public static class EstimationEndpoints
{
    public static readonly decimal[] StoryPointScale = [0, 0.5m, 1, 2, 3, 5, 8, 13, 20, 40, 100];

    public static RouteGroupBuilder MapEstimationEndpoints(this RouteGroupBuilder group)
    {
        group.MapGet("/{sessionId:guid}/tasks", Queue);
        group.MapQueueManagement();
        group.MapPost("/{sessionId:guid}/start", Start);
        group.MapPost("/{sessionId:guid}/complete", Complete);
        group.MapGet("/{sessionId:guid}/tasks/current", Current);
        group.MapPost("/{sessionId:guid}/tasks/{taskId:guid}/estimate", Estimate);
        group.MapHistoryManagement();
        return group;
    }

    private static async Task<IResult> Queue(Guid sessionId, ClaimsPrincipal principal, SessionAccess access,
        AppDbContext db, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var session = await access.RequireOwner(sessionId, principal, ct);
        var tasks = await LoadTasks(db, sessionId, ct);
        var template = await TaskTemplate.Load(db, session, ct);
        await tx.CommitAsync(ct);
        var estimated = tasks.Count(task => task.FinalStoryPoints.HasValue);
        return Results.Ok(new
        {
            session.Status, session.Revision, template,
            queue = QueueAvailability.For(session.Status, tasks.Count, estimated, true),
            totalTasks = tasks.Count, tasks = DescribeTasks(session.Status, tasks)
        });
    }

    private static async Task<IResult> Start(Guid sessionId, ClaimsPrincipal principal, SessionAccess access,
        AppDbContext db, SessionChanges changes, IOptions<CsvOptions> options, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        if (session.Status == SessionStatus.COMPLETED)
            throw new ApiException(409, "SESSION_COMPLETED", "Сессия уже завершена.");
        var started = session.Status != SessionStatus.IN_PROGRESS;
        if (started)
        {
            if (session.Status == SessionStatus.CREATED)
            {
                session.StandardDelimiter = options.Value.Delimiter;
                await db.CsvImports.Where(item => item.SessionId == sessionId && !item.Confirmed).ExecuteDeleteAsync(ct);
            }
            session.Status = SessionStatus.IN_PROGRESS;
            SessionChanges.Advance(session);
            await db.SaveChangesAsync(ct);
        }
        await transaction.CommitAsync(ct);
        if (started) await changes.Publish(session);
        return Results.Ok(session);
    }

    private static async Task<IResult> Current(Guid sessionId, ClaimsPrincipal principal, SessionAccess access,
        AppDbContext db, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var session = await access.RequireOwner(sessionId, principal, ct);
        if (session.Status != SessionStatus.IN_PROGRESS)
            throw new ApiException(409, "SESSION_NOT_IN_PROGRESS", "Оценка ещё не начата или уже завершена.");
        var tasks = await LoadTasks(db, sessionId, ct);
        await tx.CommitAsync(ct);
        if (tasks.Count == 0) throw new ApiException(404, "EMPTY_QUEUE", "В сессии ещё нет задач.");
        var current = tasks.FirstOrDefault(task => task.FinalStoryPoints is null)
            ?? throw new ApiException(404, "NO_PENDING_TASKS", "Нет задач для оценки.");
        return Results.Ok(new { session.Revision, task = TaskResponse.From(current, current.Id),
            progress = new { current = current.Position, total = tasks.Count }, storyPointScale = StoryPointScale });
    }

    private static async Task<IResult> Estimate(Guid sessionId, Guid taskId, TaskEstimateRequest request,
        ClaimsPrincipal principal, SessionAccess access, AppDbContext db, SessionChanges changes, CancellationToken ct)
    {
        // Serialize state changes for one session, including retries from multiple browser tabs.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        if (request.StoryPoints is null || !StoryPointScale.Contains(request.StoryPoints.Value))
            throw new ApiException(400, "INVALID_STORY_POINTS", "Выберите числовое значение из шкалы SP.");
        var tasks = await db.Tasks.Where(task => task.SessionId == sessionId).OrderBy(task => task.Position).ToListAsync(ct);
        var task = tasks.SingleOrDefault(task => task.Id == taskId)
            ?? throw new ApiException(404, "TASK_NOT_FOUND", "Задача не найдена в этой сессии.");
        var changed = !task.FinalStoryPoints.HasValue;
        if (!changed)
        {
            if (task.FinalStoryPoints != request.StoryPoints)
                throw new ApiException(409, "TASK_ALREADY_ESTIMATED", "Подтверждённую оценку нельзя изменить.");
        }
        else
        {
            if (session.Status != SessionStatus.IN_PROGRESS)
                throw new ApiException(409, "INVALID_SESSION_STATE", "Сначала начните оценку сессии.");
            if (tasks.First(pending => pending.FinalStoryPoints is null).Id != taskId)
                throw new ApiException(409, "TASK_NOT_CURRENT", "Подтвердите текущую задачу перед переходом к следующей.");
            QueueManagement.CheckTurn(session, task, request.ExpectedRevision);
            if (await CollaborationEndpoints.HasOpenRound(db, sessionId, ct))
                throw new ApiException(409, "ROUND_ACTIVE", "Подтвердите итог через открытый раунд.");
            task.FinalStoryPoints = request.StoryPoints;
            SessionChanges.Advance(session);
            task.UpdatedAt = session.UpdatedAt;
            await db.SaveChangesAsync(ct);
        }
        await transaction.CommitAsync(ct);
        if (changed) await changes.Publish(session);
        var next = tasks.FirstOrDefault(item => item.FinalStoryPoints is null);
        return Results.Ok(new { session.Revision, task = TaskResponse.From(task), nextTaskId = next?.Id, hasNextTask = next is not null });
    }

    internal static async Task<IResult> Summary(Guid sessionId, ClaimsPrincipal principal,
        AppDbContext db, CancellationToken ct)
    {
        // Read the session status and task totals from the same database snapshot.
        await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var session = await db.Sessions.AsNoTracking().SingleOrDefaultAsync(item => item.Id == sessionId, ct)
            ?? throw new ApiException(404, "SESSION_NOT_FOUND", "Сессия не найдена.");
        RoomAccess.RequireMember(session, principal);
        if (!RoomAccess.IsHost(session, principal) && session.Status != SessionStatus.COMPLETED)
            throw new ApiException(409, "SESSION_NOT_COMPLETED", "Сводка доступна после завершения сессии.");
        var tasks = await LoadTasks(db, sessionId, ct);
        await transaction.CommitAsync(ct);
        var estimatedTasks = tasks.Count(task => task.FinalStoryPoints.HasValue);
        return Results.Ok(new { sessionId, sessionName = session.Name, session.Status, session.Revision,
            queue = QueueAvailability.For(session.Status, tasks.Count, estimatedTasks, RoomAccess.IsHost(session, principal)),
            totalTasks = tasks.Count, estimatedTasks,
            totalStoryPoints = tasks.Sum(task => task.FinalStoryPoints ?? 0),
            agreement = (decimal?)null, averageVotingTime = (decimal?)null,
            tasks = DescribeTasks(session.Status, tasks) });
    }

    private static async Task<IResult> Complete(Guid sessionId, ClaimsPrincipal principal, SessionAccess access,
        AppDbContext db, SessionChanges changes, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        var completed = session.Status != SessionStatus.COMPLETED;
        if (completed)
        {
            if (!await db.Tasks.AnyAsync(task => task.SessionId == sessionId, ct))
                throw new ApiException(409, "EMPTY_QUEUE", "Добавьте и оцените хотя бы одну задачу.");
            if (session.Status != SessionStatus.IN_PROGRESS
                || await db.Tasks.AnyAsync(task => task.SessionId == sessionId && task.FinalStoryPoints == null, ct))
                throw new ApiException(409, "UNFINISHED_TASKS", "Завершите оценку всех задач перед завершением сессии.");
            session.Status = SessionStatus.COMPLETED;
            var invitation = await db.Collaboration.FindAsync([sessionId], ct);
            if (invitation is not null) invitation.ShortCode = null;
            SessionChanges.Advance(session);
            if (session.HistoryPendingUntil.HasValue)
            {
                session.HistoryPendingUntil = null;
                session.HistoryRevision = session.Revision;
            }
            await db.SaveChangesAsync(ct);
        }
        await transaction.CommitAsync(ct);
        if (completed) await changes.Publish(session);
        return Results.Ok(session);
    }

    private static IEnumerable<TaskResponse> DescribeTasks(SessionStatus status, List<SessionTask> tasks)
    {
        var currentId = status == SessionStatus.IN_PROGRESS
            ? tasks.FirstOrDefault(task => task.FinalStoryPoints is null)?.Id
            : null;
        return tasks.Select(task => TaskResponse.From(task, currentId));
    }

    private static Task<List<SessionTask>> LoadTasks(AppDbContext db, Guid sessionId, CancellationToken ct) =>
        db.Tasks.AsNoTracking().Where(task => task.SessionId == sessionId).OrderBy(task => task.Position).ToListAsync(ct);
}
