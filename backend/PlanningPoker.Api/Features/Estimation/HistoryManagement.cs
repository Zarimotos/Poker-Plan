using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Timeouts;
using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Features.Import;
using PlanningPoker.Api.Features.Sessions;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Estimation;

public sealed class SessionHistory
{
    public Guid SessionId { get; set; }
    public required string DataJson { get; set; }
}

internal sealed record HistoricalTask(string Id, string Title, decimal StoryPoints, string? Description, string? Url, string[] Tags);
internal sealed record HistoryRowError(int RowNumber, string Field, string Code, string Message);
internal sealed record HistoryReport(string FileName, int TotalRows, int AcceptedRows, int RejectedRows, List<HistoryRowError> Errors);
internal sealed record HistoryDataset(HistoryReport Report, List<HistoricalTask> Tasks);

internal static class HistoryManagement
{
    public static void MapHistoryManagement(this RouteGroupBuilder group)
    {
        var history = group.MapGroup("/{sessionId:guid}/history");
        history.WithRequestTimeout("csv");
        history.MapGet("/", Read);
        history.MapPut("/", Replace);
        history.MapDelete("/", Delete);
    }

    private static async Task<IResult> Read(Guid sessionId, ClaimsPrincipal principal,
        SessionAccess access, AppDbContext db, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var session = await access.RequireOwner(sessionId, principal, ct);
        var state = await db.History.AsNoTracking().SingleOrDefaultAsync(item => item.SessionId == sessionId, ct);
        await tx.CommitAsync(ct);
        return state is null ? Results.NotFound(new ApiError("HISTORY_NOT_FOUND", "Историческая выборка отсутствует."))
            : Report(Deserialize(state).Report, session);
    }

    private static async Task<IResult> Replace(Guid sessionId, long? expectedVersion, HttpRequest request,
        ClaimsPrincipal principal, HistoryUpdates updates, CsvParser parser, CancellationToken ct)
    {
        var attempt = await updates.Begin(sessionId, principal, expectedVersion, ct);
        try
        {
            if (!request.HasFormContentType) throw MissingFile();
            var form = await request.ReadFormAsync(ct);
            if (form.Files.Count != 1 || form.Files.GetFile("file") is not { } file) throw MissingFile();
            var document = await parser.Read(file, ct);
            var dataset = Parse(Path.GetFileName(file.FileName), document);
            if (dataset.Tasks.Count == 0)
            {
                await updates.Reject(sessionId, attempt, "HISTORY_NO_VALID_ROWS");
                return Results.UnprocessableEntity(new { code = "HISTORY_NO_VALID_ROWS",
                    message = "В файле нет пригодных исторических задач.", report = dataset.Report });
            }

            var session = await updates.Accept(sessionId, attempt, JsonSerializer.Serialize(dataset), ct);
            return Report(dataset.Report, session);
        }
        catch (Exception error)
        {
            var code = error switch
            {
                ApiException api => api.Code,
                OperationCanceledException => "HISTORY_UPDATE_CANCELLED",
                BadHttpRequestException or InvalidDataException => "INVALID_REQUEST",
                _ => "HISTORY_UPDATE_FAILED"
            };
            await updates.Reject(sessionId, attempt, code);
            throw;
        }
    }

    private static IResult Report(HistoryReport report, PokerSession session) => Results.Ok(new
    {
        report.FileName, report.TotalRows, report.AcceptedRows, report.RejectedRows, report.Errors,
        version = session.HistoryVersion, session.Revision
    });

    private static async Task<IResult> Delete(Guid sessionId, long? expectedVersion, ClaimsPrincipal principal,
        HistoryUpdates updates, CancellationToken ct)
    {
        await updates.Delete(sessionId, principal, expectedVersion, ct);
        return Results.NoContent();
    }

    public static HistoryDataset Deserialize(SessionHistory state) =>
        JsonSerializer.Deserialize<HistoryDataset>(state.DataJson)!;

    private static HistoryDataset Parse(string fileName, CsvDocument document)
    {
        var columns = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        for (var index = 0; index < document.Headers.Length; index++)
        {
            var header = document.Headers[index].Trim();
            if (header.Length > 0 && !columns.TryAdd(header, index))
                throw new ApiException(400, "HISTORY_DUPLICATE_COLUMN", "Названия исторических колонок должны быть уникальны.");
        }
        if (!columns.ContainsKey("id") || !columns.ContainsKey("title") || !columns.ContainsKey("storyPoints"))
            throw new ApiException(400, "HISTORY_REQUIRED_COLUMNS", "Укажите колонки id, title и storyPoints.");
        var tasks = new List<HistoricalTask>();
        var errors = new List<HistoryRowError>();
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var row in document.Rows)
        {
            var previousErrors = errors.Count;
            void Error(string field, string code, string message) => errors.Add(new(row.RowNumber, field, code, message));
            if (row.Values.Length != document.Headers.Length)
            {
                Error("row", "COLUMN_COUNT", "Число значений отличается от числа колонок.");
                continue;
            }
            string? Value(string column) => columns.TryGetValue(column, out var index) ? row.Values[index].Trim() : null;
            var id = Value("id")!;
            var title = Value("title")!;
            var description = Value("description");
            var url = Value("url");
            if (id.Length is 0 or > 200) Error("id", "INVALID_ID", "Длина ID должна быть от 1 до 200 символов.");
            if (title.Length is 0 or > 500) Error("title", "INVALID_TITLE", "Длина названия должна быть от 1 до 500 символов.");
            if (!decimal.TryParse(Value("storyPoints"), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var points))
                Error("storyPoints", "INVALID_STORY_POINTS", "Укажите неотрицательное число с десятичной точкой.");
            if (description?.Length > 10000) Error("description", "INVALID_DESCRIPTION", "Описание длиннее 10000 символов.");
            if (!string.IsNullOrEmpty(url) && (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")))
                Error("url", "INVALID_URL", "Укажите абсолютный HTTP(S) URL.");
            if (ids.Contains(id)) Error("id", "DUPLICATE_ID", "Такая задача уже есть в выборке.");
            if (errors.Count != previousErrors) continue;
            ids.Add(id);
            tasks.Add(new(id, title, points, description, string.IsNullOrEmpty(url) ? null : url,
                (Value("tags") ?? "").Split(';', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)));
        }
        return new(new HistoryReport(fileName, document.Rows.Count, tasks.Count, document.Rows.Count - tasks.Count, errors), tasks);
    }

    private static ApiException MissingFile() => new(400, "FILE_REQUIRED", "Передайте один CSV-файл в поле file.");
}
