using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Features.Collaboration;
using PlanningPoker.Api.Features.Import;
using PlanningPoker.Api.Features.Sessions;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Estimation;

internal static class QueueManagement
{
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public sealed record TaskField([property: JsonRequired] int ColumnIndex, string Value);

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public sealed record AddTaskRequest(List<TaskField> Fields);

    public sealed record ReorderRequest(Guid[] TaskIds, long? ExpectedRevision);
    public sealed record SkipRequest(long? ExpectedRevision);

    public static void MapQueueManagement(this RouteGroupBuilder group)
    {
        group.MapPost("/{sessionId:guid}/tasks", Add);
        group.MapPut("/{sessionId:guid}/tasks/order", Reorder);
        group.MapPost("/{sessionId:guid}/tasks/{taskId:guid}/skip", Skip);
    }

    private static async Task<IResult> Add(Guid sessionId, AddTaskRequest request, HttpContext context,
        AppDbContext db, SessionAccess access, CsvValidator validator, SessionChanges changes, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, context.User, ct);
        RequireEditable(session);
        var template = (await TaskTemplate.Load(db, session, ct))!;
        var row = ValidateTask(request, template, validator);
        if (!row.IsValid)
            return Results.BadRequest(new { code = "INVALID_TASK", message = "Проверьте поля задачи.", errors = row.Errors });

        var key = SessionEndpoints.ReadCreationKey(context.Request);
        var tasks = db.Tasks.Where(task => task.SessionId == sessionId);
        if (key is not null)
        {
            var existing = await tasks.SingleOrDefaultAsync(task => task.CreationKey == key, ct);
            if (existing is not null)
            {
                var values = JsonSerializer.Deserialize<string[]>(existing.SourceValuesJson)!;
                if (!values.SequenceEqual(row.SourceValues))
                    throw new ApiException(409, "IDEMPOTENCY_KEY_REUSED", "Этот ключ уже использован для другой задачи.");
                return Results.Ok(new { taskId = existing.Id, session.Revision });
            }
        }
        if (await tasks.AnyAsync(task => task.ExternalId == row.ExternalId, ct))
            throw new ApiException(409, "DUPLICATE_TASK_ID", "Задача с таким ID уже есть в сессии.");

        var position = await tasks.CountAsync(ct) + 1;
        SessionChanges.Advance(session);
        var task = row.ToSessionTask(sessionId, position, session.UpdatedAt);
        task.IsManual = true;
        task.CreationKey = key;
        db.Tasks.Add(task);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await changes.Publish(session);
        return Results.Created($"/api/v1/sessions/{sessionId}/tasks", new { taskId = task.Id, session.Revision });
    }

    private static PreviewTask ValidateTask(AddTaskRequest request, TaskTemplate template, CsvValidator validator)
    {
        var values = new string[template.Headers.Length];
        var target = template.PointsIndex;
        foreach (var field in request.Fields ?? [])
        {
            if (field is null || field.ColumnIndex < 0 || field.ColumnIndex >= values.Length
                || values[field.ColumnIndex] is not null || field.Value is null || field.Value.Contains('\0'))
                throw new ApiException(400, "INVALID_TASK_FIELD", "Проверьте индексы и значения полей задачи.");
            if (field.ColumnIndex == target)
                throw new ApiException(400, "STORY_POINTS_NOT_ALLOWED", "Итоговые SP задаются только при оценке.");
            values[field.ColumnIndex] = field.Value;
        }

        for (var index = 0; index < values.Length; index++) values[index] ??= "";
        var document = new CsvDocument(template.Headers, [new CsvRow(1, values)], template.Delimiter);
        return validator.Validate(Guid.Empty, document, template.Mapping).Tasks.Single();
    }

    private static async Task<IResult> Reorder(Guid sessionId, ReorderRequest request, ClaimsPrincipal principal,
        AppDbContext db, SessionAccess access, SessionChanges changes, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        RequireEditable(session);
        RequireRevision(session, request.ExpectedRevision);
        var waiting = await PendingTasks(db, sessionId)
            .Skip(session.Status == SessionStatus.IN_PROGRESS ? 1 : 0).ToListAsync(ct);
        var byId = waiting.ToDictionary(task => task.Id);
        if (request.TaskIds is null || request.TaskIds.Length != waiting.Count || waiting.Count < 2
            || !request.TaskIds.ToHashSet().SetEquals(byId.Keys))
            throw new ApiException(409, "INVALID_TASK_ORDER", "Передайте все ожидающие задачи ровно по одному разу.");

        if (waiting.Select(task => task.Id).SequenceEqual(request.TaskIds))
            return Results.Ok(new { session.Revision });
        var ordered = request.TaskIds.Select(id => byId[id]).ToList();
        await ApplyOrder(db, ordered, waiting[0].Position, session, ct);
        await tx.CommitAsync(ct);
        await changes.Publish(session);
        return Results.Ok(new { session.Revision });
    }

    private static async Task<IResult> Skip(Guid sessionId, Guid taskId, SkipRequest request, ClaimsPrincipal principal,
        AppDbContext db, SessionAccess access, SessionChanges changes, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        if (session.Status != SessionStatus.IN_PROGRESS)
            throw new ApiException(409, "SESSION_NOT_IN_PROGRESS", "Пропуск доступен только во время оценки.");
        RequireRevision(session, request.ExpectedRevision);
        var pending = await PendingTasks(db, sessionId).ToListAsync(ct);
        if (pending.Count == 0 || pending[0].Id != taskId)
            throw new ApiException(409, "TASK_NOT_CURRENT", "Текущая задача изменилась.");
        if (pending.Count == 1)
            throw new ApiException(409, "LAST_PENDING_TASK", "Нельзя пропустить единственную оставшуюся задачу.");

        var current = pending[0];
        await CollaborationEndpoints.DiscardRound(db, sessionId, taskId, ct);
        current.WasSkipped = true;
        pending.RemoveAt(0);
        pending.Add(current);
        await ApplyOrder(db, pending, current.Position, session, ct);
        await tx.CommitAsync(ct);
        await changes.Publish(session);
        return Results.Ok(new { nextTaskId = pending[0].Id, session.Revision });
    }

    private static IOrderedQueryable<SessionTask> PendingTasks(AppDbContext db, Guid sessionId) =>
        db.Tasks.Where(task => task.SessionId == sessionId && task.FinalStoryPoints == null)
            .OrderBy(task => task.Position);

    private static async Task ApplyOrder(AppDbContext db, List<SessionTask> tasks, int start,
        PokerSession session, CancellationToken ct)
    {
        // Free the old positions inside this transaction before swapping unique (SessionId, Position) keys.
        SessionChanges.Advance(session);
        for (var index = 0; index < tasks.Count; index++)
        {
            var task = tasks[index];
            var position = start + index;
            if (task.Position == position) continue;
            task.Position = -position;
            task.UpdatedAt = session.UpdatedAt;
        }
        await db.SaveChangesAsync(ct);
        foreach (var task in tasks) task.Position = Math.Abs(task.Position);
        await db.SaveChangesAsync(ct);
    }

    private static void RequireEditable(PokerSession session)
    {
        if (session.Status == SessionStatus.CREATED)
            throw new ApiException(409, "TEMPLATE_NOT_FIXED", "Подтвердите импорт или начните сессию без CSV.");
        if (session.Status == SessionStatus.COMPLETED)
            throw new ApiException(409, "SESSION_COMPLETED", "Сессия уже завершена.");
    }

    public static void CheckTurn(PokerSession session, SessionTask task, long? expectedRevision)
    {
        // Older clients omit the revision. A returned task can have outstanding commands from a previous turn.
        if (task.WasSkipped || expectedRevision.HasValue) RequireRevision(session, expectedRevision);
    }

    private static void RequireRevision(PokerSession session, long? expected)
    {
        if (expected is null)
            throw new ApiException(400, "REVISION_REQUIRED", "Передайте expectedRevision из актуального состояния сессии.");
        if (session.Revision != expected)
            throw new ApiException(409, "STALE_REVISION", "Состояние сессии изменилось. Обновите данные.");
    }
}
