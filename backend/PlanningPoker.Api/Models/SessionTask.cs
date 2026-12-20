namespace PlanningPoker.Api.Models;

public class SessionTask
{
    public Guid Id { get; set; }
    public Guid SessionId { get; set; }
    public required string ExternalId { get; set; }
    public required string Title { get; set; }
    public string? Description { get; set; }
    public string? YoutrackUrl { get; set; }
    public string? Priority { get; set; }
    public string? Notes { get; set; }
    public string[] Tags { get; set; } = [];
    public string AttributesJson { get; set; } = "{}";
    public string SourceValuesJson { get; set; } = "[]";
    public decimal? FinalStoryPoints { get; set; }
    public int Position { get; set; }
    public int OriginalPosition { get; set; }
    public bool IsManual { get; set; }
    public bool WasSkipped { get; set; }
    public string? CreationKey { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
