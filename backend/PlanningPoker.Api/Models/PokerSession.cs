namespace PlanningPoker.Api.Models;

public class PokerSession
{
    public Guid Id { get; set; }
    public required string Name { get; set; }
    public required string HostName { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}