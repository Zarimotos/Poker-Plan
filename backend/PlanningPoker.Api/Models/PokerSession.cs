namespace PlanningPoker.Api.Models;

public class PokerSession
{
    public Guid Id { get; set; }
    public required string Name { get; set; }
    public required string HostName { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public Guid? OwnerId { get; set; }
    [System.Text.Json.Serialization.JsonIgnore]
    public string? CreationKey { get; set; }
    public SessionStatus Status { get; set; } = SessionStatus.CREATED;
    public long Revision { get; set; }
    [System.Text.Json.Serialization.JsonIgnore]
    public char? StandardDelimiter { get; set; }
    [System.Text.Json.Serialization.JsonIgnore]
    public long HistoryVersion { get; set; }
    [System.Text.Json.Serialization.JsonIgnore]
    public long HistoryRevision { get; set; }
    [System.Text.Json.Serialization.JsonIgnore]
    public DateTimeOffset? HistoryPendingUntil { get; set; }
    [System.Text.Json.Serialization.JsonIgnore]
    public string? HistoryErrorCode { get; set; }
}

public enum SessionStatus { CREATED, TASKS_IMPORTED, IN_PROGRESS, COMPLETED }
