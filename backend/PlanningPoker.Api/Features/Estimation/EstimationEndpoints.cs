using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Features.Sessions;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Estimation;

public record EstimateRequest(decimal? StoryPoints);

public static class EstimationEndpoints
{
    public static readonly decimal[] StoryPointScale = [0, 0.5m, 1, 2, 3, 5, 8, 13, 20, 40, 100];

    public static RouteGroupBuilder MapEstimationEndpoints(this RouteGroupBuilder group)
    {
        group.MapGet("/{sessionId:guid}/tasks", Queue);
        group.MapPost("/{sessionId:guid}/start", Start);
        group.MapPost("/{sessionId:guid}/complete", Complete);
        group.MapGet("/{sessionId:guid}/tasks/current", Current);
        group.MapPost("/{sessionId:guid}/tasks/{taskId:guid}/estimate", Estimate);
        group.MapGet("/{sessionId:guid}/summary", Summary);
        return group;
    }

    private static async Task<IResult> Queue(Guid sessionId, ClaimsPrincipal principal, SessionAccess access,
        AppDbContext db, CancellationToken ct)
    {
        var session = await access.RequireOwner(sessionId, principal, ct);
        var tasks = await LoadTasks(db, sessionId, ct);
        return Results.Ok(new { totalTasks = tasks.Count, tasks = DescribeTasks(session.Status, tasks) });
    }

    private static async Task<IResult> Start(Guid sessionId, ClaimsPrincipal principal, SessionAccess access,
        AppDbContext db, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        if (session.Status is not (SessionStatus.TASKS_IMPORTED or SessionStatus.IN_PROGRESS))
            throw new ApiException(409, "INVALID_SESSION_STATE", "Начать оценку можно после импорта задач.");
        if (session.Status == SessionStatus.TASKS_IMPORTED)
        {
            session.Status = SessionStatus.IN_PROGRESS;
            session.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
        }
        await transaction.CommitAsync(ct);
        return Results.Ok(session);
    }

    private static async Task<IResult> Current(Guid sessionId, ClaimsPrincipal principal, SessionAccess access,
        AppDbContext db, CancellationToken ct)
    {
        var session = await access.RequireOwner(sessionId, principal, ct);
        if (session.Status != SessionStatus.IN_PROGRESS)
            throw new ApiException(409, "SESSION_NOT_IN_PROGRESS", "Оценка ещё не начата или уже завершена.");
        var tasks = await LoadTasks(db, sessionId, ct);
        var current = tasks.FirstOrDefault(task => task.FinalStoryPoints is null)
            ?? throw new ApiException(404, "NO_PENDING_TASKS", "Нет задач для оценки.");
        return Results.Ok(new { task = TaskResponse.From(current, current.Id),
            progress = new { current = current.Position, total = tasks.Count }, storyPointScale = StoryPointScale });
    }

    private static async Task<IResult> Estimate(Guid sessionId, Guid taskId, EstimateRequest request,
        ClaimsPrincipal principal, SessionAccess access, AppDbContext db, CancellationToken ct)
    {
        // Serialize state changes for one session, including retries from multiple browser tabs.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        if (request.StoryPoints is null || !StoryPointScale.Contains(request.StoryPoints.Value))
            throw new ApiException(400, "INVALID_STORY_POINTS", "Выберите числовое значение из шкалы SP.");
        var tasks = await db.Tasks.Where(task => task.SessionId == sessionId).OrderBy(task => task.Position).ToListAsync(ct);
        var task = tasks.SingleOrDefault(task => task.Id == taskId)
            ?? throw new ApiException(404, "TASK_NOT_FOUND", "Задача не найдена в этой сессии.");
        if (task.FinalStoryPoints.HasValue)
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
            task.FinalStoryPoints = request.StoryPoints;
            task.UpdatedAt = session.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
        }
        await transaction.CommitAsync(ct);
        var next = tasks.FirstOrDefault(item => item.FinalStoryPoints is null);
        return Results.Ok(new { task = TaskResponse.From(task), nextTaskId = next?.Id, hasNextTask = next is not null });
    }

    private static async Task<IResult> Summary(Guid sessionId, ClaimsPrincipal principal, SessionAccess access,
        AppDbContext db, CancellationToken ct)
    {
        // Read the session status and task totals from the same database snapshot.
        await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var session = await access.RequireOwner(sessionId, principal, ct);
        var tasks = await LoadTasks(db, sessionId, ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(new { sessionId, sessionName = session.Name, session.Status,
            totalTasks = tasks.Count, estimatedTasks = tasks.Count(task => task.FinalStoryPoints.HasValue),
            totalStoryPoints = tasks.Sum(task => task.FinalStoryPoints ?? 0),
            agreement = (decimal?)null, averageVotingTime = (decimal?)null,
            tasks = DescribeTasks(session.Status, tasks) });
    }

    private static async Task<IResult> Complete(Guid sessionId, ClaimsPrincipal principal, SessionAccess access,
        AppDbContext db, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        if (session.Status != SessionStatus.COMPLETED)
        {
            if (session.Status != SessionStatus.IN_PROGRESS
                || await db.Tasks.AnyAsync(task => task.SessionId == sessionId && task.FinalStoryPoints == null, ct))
                throw new ApiException(409, "UNFINISHED_TASKS", "Завершите оценку всех задач перед завершением сессии.");
            session.Status = SessionStatus.COMPLETED;
            session.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
        }
        await transaction.CommitAsync(ct);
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
