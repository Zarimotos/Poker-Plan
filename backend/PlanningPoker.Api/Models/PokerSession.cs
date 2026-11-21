namespace PlanningPoker.Api.Models;

public class PokerSession
{
    public Guid Id { get; set; }
    public required string Name { get; set; }
    public required string HostName { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public Guid? OwnerId { get; set; }
    public SessionStatus Status { get; set; } = SessionStatus.CREATED;
}

public enum SessionStatus { CREATED, TASKS_IMPORTED, IN_PROGRESS, COMPLETED }
