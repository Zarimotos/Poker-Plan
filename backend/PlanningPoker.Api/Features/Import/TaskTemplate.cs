using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Import;

internal sealed class TaskTemplate
{
    internal required CsvDocument Document { get; init; }
    internal string? FileName { get; init; }
    public required List<ColumnMapping> Mapping { get; init; }
    public string Source => FileName is null ? "standard" : "import";
    public string[] Headers => Document.Headers;
    public char Delimiter => Document.Delimiter;
    internal int PointsIndex => Mapping.Single(column => column.Role == "FINAL_SP_TARGET").ColumnIndex;

    public static async Task<TaskTemplate?> Load(AppDbContext db, PokerSession session, CancellationToken ct)
    {
        if (session.Status == SessionStatus.CREATED) return null;
        if (session.StandardDelimiter is { } delimiter)
        {
            return new TaskTemplate
            {
                Document = new CsvDocument(
                    ["id", "title", "description", "url", "priority", "notes", "tags", "storyPoints"], [], delimiter),
                Mapping =
                [
                    new(0, "TASK_ID"), new(1, "TITLE"), new(2, "DESCRIPTION"), new(3, "YOUTRACK_URL"),
                    new(4, "PRIORITY"), new(5, "NOTES"), new(6, "TAGS"), new(7, "FINAL_SP_TARGET")
                ]
            };
        }

        var import = await db.CsvImports.AsNoTracking()
            .SingleOrDefaultAsync(item => item.SessionId == session.Id && item.Confirmed, ct)
            ?? throw new ApiException(404, "CSV_IMPORT_NOT_FOUND", "Для этой сессии нет импортированного CSV.");
        return new TaskTemplate
        {
            FileName = import.FileName,
            Document = JsonSerializer.Deserialize<CsvDocument>(import.DocumentJson)!,
            Mapping = JsonSerializer.Deserialize<List<ColumnMapping>>(import.MappingJson!)!
        };
    }
}
