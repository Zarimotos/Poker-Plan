using System.Text.Json;
using System.Text.Json.Serialization;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Import;

public record CsvRow(int RowNumber, string[] Values);
public record CsvDocument(string[] Headers, List<CsvRow> Rows, char Delimiter = CsvOptions.DefaultDelimiter);
public record ColumnMapping([property: JsonRequired] int ColumnIndex, string Role, string? AttributeName = null);
public record MappingRequest(Guid PreviewId, List<ColumnMapping> Mapping);
public record ConfirmImportRequest(Guid PreviewId);
public record RowError(string Field, string Message, string? SourceColumn = null, int? ColumnIndex = null);
public record PreviewTask(int RowNumber, string ExternalId, string Title, string? Description,
    string? YoutrackUrl, string? Priority, string? Notes, string[] Tags,
    Dictionary<string, string> Attributes, string[] SourceValues, List<RowError> Errors)
{
    public bool IsValid => Errors.Count == 0;

    internal SessionTask ToSessionTask(Guid sessionId, int position, DateTimeOffset now) => new()
    {
        Id = Guid.NewGuid(), SessionId = sessionId, ExternalId = ExternalId, Title = Title,
        Description = Description, YoutrackUrl = YoutrackUrl, Priority = Priority, Notes = Notes, Tags = Tags,
        AttributesJson = JsonSerializer.Serialize(Attributes), SourceValuesJson = JsonSerializer.Serialize(SourceValues),
        Position = position, OriginalPosition = position, CreatedAt = now, UpdatedAt = now
    };
}
public record CsvPreview(Guid PreviewId, int TotalRows, int ValidTasks, int InvalidRows,
    List<PreviewTask> Tasks, string Warning);

public sealed class CsvOptions
{
    public const char DefaultDelimiter = ',';
    public const int DefaultTimeoutSeconds = 30;

    public int MaxBytes { get; set; } = 2 * 1024 * 1024;
    public int TimeoutSeconds { get; set; } = DefaultTimeoutSeconds;
    public int MaxTasks { get; set; } = 200;
    public char Delimiter { get; set; } = DefaultDelimiter;

    public static bool IsValidDelimiter(char value) =>
        value is not ('"' or '\uFEFF') && !char.IsControl(value) && !char.IsWhiteSpace(value) && !char.IsSurrogate(value);
}
