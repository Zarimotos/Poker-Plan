using System.Text.Json;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Estimation;

public record TaskResponse(Guid Id, Guid SessionId, string ExternalId, string Title, string? Description,
    string? YoutrackUrl, string? Priority, string? Notes, string[] Tags, Dictionary<string, string> Attributes,
    decimal? FinalStoryPoints, string Status, int Position, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt,
    bool IsManual, bool WasSkipped)
{
    public static TaskResponse From(SessionTask task, Guid? currentId = null) => new(task.Id, task.SessionId,
        task.ExternalId, task.Title, task.Description, task.YoutrackUrl, task.Priority, task.Notes,
        task.Tags, JsonSerializer.Deserialize<Dictionary<string, string>>(task.AttributesJson)!,
        task.FinalStoryPoints, StatusFor(task.Id, task.FinalStoryPoints, currentId),
        task.Position, task.CreatedAt, task.UpdatedAt, task.IsManual, task.WasSkipped);

    internal static string StatusFor(Guid id, decimal? points, Guid? currentId) =>
        points.HasValue ? "ESTIMATED" : id == currentId ? "ESTIMATING" : "PENDING";
}
