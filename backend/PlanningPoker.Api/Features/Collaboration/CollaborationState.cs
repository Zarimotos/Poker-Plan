namespace PlanningPoker.Api.Features.Collaboration;

public sealed class CollaborationState
{
    public Guid SessionId { get; set; }
    public string? InviteCode { get; set; }
    public string? ShortCode { get; set; }
    public string DataJson { get; set; } = "{}";
}

public sealed class GuestJoinAttempt
{
    public required string Id { get; set; }
    public Guid SessionId { get; set; }
    public string? ShortCode { get; set; }
}

internal sealed class Room
{
    public List<Participant> Participants { get; init; } = [];
    public List<Round> Rounds { get; init; } = [];
    public List<TaskComment> Comments { get; init; } = [];
}

internal sealed record Participant(Guid Id, string DisplayName, string? JoinAttemptHash = null, DateTimeOffset? ExpiresAt = null);
internal sealed record TaskComment(Guid Id, Guid TaskId, Guid AuthorId, string DisplayName, string Text, DateTimeOffset CreatedAt);
internal sealed record Round(Guid Id, Guid TaskId, Dictionary<Guid, decimal> Votes)
{
    public string Phase { get; set; } = "VOTING";
    public decimal? FinalStoryPoints { get; set; }
}
