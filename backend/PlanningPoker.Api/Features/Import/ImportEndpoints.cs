using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Timeouts;
using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Features.Collaboration;
using PlanningPoker.Api.Features.Sessions;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Import;

public static class ImportEndpoints
{
    public static RouteGroupBuilder MapImportEndpoints(this RouteGroupBuilder group)
    {
        var csv = group.MapGroup("/{sessionId:guid}/csv");
        csv.WithRequestTimeout("csv");
        csv.MapPost("/preview", Upload);
        csv.MapGet("/preview", ReadDraft);
        csv.MapPut("/preview", MapColumns);
        csv.MapDelete("/preview/{previewId:guid}", Cancel);
        csv.MapPost("/import", Confirm);
        csv.MapGet("/export", Export);
        return group;
    }

    private static async Task<IResult> ReadDraft(Guid sessionId, ClaimsPrincipal principal,
        SessionAccess access, AppDbContext db, CsvValidator validator, CancellationToken ct)
    {
        await access.RequireOwner(sessionId, principal, ct);
        var draft = await db.CsvImports.AsNoTracking().SingleOrDefaultAsync(
            item => item.SessionId == sessionId && !item.Confirmed, ct)
            ?? throw new ApiException(404, "CSV_DRAFT_NOT_FOUND", "Черновик импорта не найден.");
        var document = JsonSerializer.Deserialize<CsvDocument>(draft.DocumentJson)!;
        var mapping = draft.MappingJson is null ? null : JsonSerializer.Deserialize<List<ColumnMapping>>(draft.MappingJson);
        var preview = mapping is null ? null : validator.Validate(draft.PreviewId, document, mapping);
        return Results.Ok(new { draft.PreviewId, draft.FileName, document.Delimiter, columns = Columns(document),
            totalRows = document.Rows.Count, mapping, preview });
    }

    private static async Task<IResult> Export(Guid sessionId, ClaimsPrincipal principal,
        SessionAccess access, AppDbContext db, CancellationToken ct)
    {
        var session = await access.RequireOwner(sessionId, principal, ct);
        if (session.Status != SessionStatus.COMPLETED)
            throw new ApiException(409, "SESSION_NOT_COMPLETED", "Завершите сессию перед экспортом.");
        var import = await db.CsvImports.AsNoTracking().SingleOrDefaultAsync(item => item.SessionId == sessionId && item.Confirmed, ct)
            ?? throw new ApiException(404, "CSV_IMPORT_NOT_FOUND", "Для этой сессии нет импортированного CSV.");
        var tasks = await db.Tasks.AsNoTracking().Where(task => task.SessionId == sessionId)
            .OrderBy(task => task.Position).ToListAsync(ct);
        return Results.File(CsvExport.Write(import, tasks), "text/csv; charset=utf-8",
            Path.GetFileNameWithoutExtension(import.FileName) + "-results.csv");
    }

    private static IEnumerable<object> Columns(CsvDocument document) =>
        document.Headers.Select((name, index) => new { index, name });

    private static async Task<IResult> Upload(Guid sessionId, HttpRequest request, ClaimsPrincipal principal,
        SessionAccess access, AppDbContext db, CsvParser parser, CancellationToken ct)
    {
        await access.RequireOwner(sessionId, principal, ct);
        if (!request.HasFormContentType) throw new ApiException(400, "FILE_REQUIRED", "Передайте CSV в multipart/form-data.");
        var form = await request.ReadFormAsync(ct);
        if (form.Files.Count != 1 || form.Files.GetFile("file") is not { } file)
            throw new ApiException(400, "FILE_REQUIRED", "Выберите один CSV-файл в поле file.");
        var document = await parser.Read(file, ct);
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        RequireNotImported(session);
        var import = await db.CsvImports.FindAsync([sessionId], ct);
        if (import is null)
        {
            import = new CsvImport { SessionId = sessionId, FileName = "", DocumentJson = "" };
            db.CsvImports.Add(import);
        }
        import.PreviewId = Guid.NewGuid();
        import.FileName = Path.GetFileName(file.FileName);
        import.DocumentJson = JsonSerializer.Serialize(document);
        import.MappingJson = null;
        session.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(new { import.PreviewId, import.FileName, document.Delimiter, columns = Columns(document),
            totalRows = document.Rows.Count });
    }

    private static async Task<IResult> MapColumns(Guid sessionId, MappingRequest request, ClaimsPrincipal principal,
        SessionAccess access, AppDbContext db, CsvValidator validator, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        RequireNotImported(session);
        var import = await RequirePreview(db, sessionId, request.PreviewId, ct);
        // Both the mapping and its confirmation token change under the session lock.
        var preview = validator.Validate(Guid.NewGuid(), JsonSerializer.Deserialize<CsvDocument>(import.DocumentJson)!, request.Mapping);
        import.PreviewId = preview.PreviewId;
        import.MappingJson = JsonSerializer.Serialize(request.Mapping);
        session.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(preview);
    }

    private static async Task<IResult> Cancel(Guid sessionId, Guid previewId, ClaimsPrincipal principal,
        SessionAccess access, AppDbContext db, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        RequireNotImported(session);
        var import = await RequirePreview(db, sessionId, previewId, ct);
        db.CsvImports.Remove(import);
        session.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.NoContent();
    }

    private static async Task<IResult> Confirm(Guid sessionId, ConfirmImportRequest request, ClaimsPrincipal principal,
        SessionAccess access, AppDbContext db, CsvValidator validator, SessionChanges changes, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var session = await access.LockOwner(sessionId, principal, ct);
        var import = await RequirePreview(db, sessionId, request.PreviewId, ct);
        if (import.Confirmed)
            return Results.Ok(new { importedCount = await db.Tasks.CountAsync(task => task.SessionId == sessionId, ct), alreadyImported = true });
        RequireNotImported(session);
        var preview = validator.Validate(import.PreviewId, JsonSerializer.Deserialize<CsvDocument>(import.DocumentJson)!,
            import.MappingJson is null ? null : JsonSerializer.Deserialize<List<ColumnMapping>>(import.MappingJson));
        if (preview.ValidTasks == 0) throw new ApiException(400, "NO_VALID_TASKS", "В файле нет корректных задач.");
        var now = DateTimeOffset.UtcNow;
        var tasks = preview.Tasks.Where(task => task.IsValid).Select((task, index) => new SessionTask
        {
            Id = Guid.NewGuid(), SessionId = sessionId, ExternalId = task.ExternalId, Title = task.Title,
            Description = task.Description, YoutrackUrl = task.YoutrackUrl, Priority = task.Priority,
            Notes = task.Notes, Tags = task.Tags, AttributesJson = JsonSerializer.Serialize(task.Attributes),
            SourceValuesJson = JsonSerializer.Serialize(task.SourceValues), Position = index + 1,
            CreatedAt = now, UpdatedAt = now
        }).ToList();
        db.Tasks.AddRange(tasks);
        import.Confirmed = true;
        session.Status = SessionStatus.TASKS_IMPORTED;
        SessionChanges.Advance(session);
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        await changes.Publish(session);
        return Results.Created($"/api/v1/sessions/{sessionId}/tasks", new { importedCount = tasks.Count });
    }

    private static void RequireNotImported(PokerSession session)
    {
        if (session.Status != SessionStatus.CREATED)
            throw new ApiException(409, "ALREADY_IMPORTED", "В сессию уже импортирован файл.");
    }

    private static async Task<CsvImport> RequirePreview(AppDbContext db, Guid sessionId, Guid previewId, CancellationToken ct)
    {
        var import = await db.CsvImports.FindAsync([sessionId], ct);
        if (import is null || import.PreviewId != previewId)
            throw new ApiException(409, "STALE_PREVIEW", "Предпросмотр отсутствует или заменён. Обновите черновик.");
        return import;
    }
}
