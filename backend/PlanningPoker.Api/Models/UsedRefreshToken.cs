namespace PlanningPoker.Api.Models;

public sealed class UsedRefreshToken
{
    public required string Id { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
}
