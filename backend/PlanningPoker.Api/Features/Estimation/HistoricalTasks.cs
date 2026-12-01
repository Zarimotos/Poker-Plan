using System.Security.Claims;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Features.Sessions;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Estimation;

internal static partial class HistoricalTasks
{
    public static async Task<IResult> Find(Guid sessionId, Guid taskId, int? limit, ClaimsPrincipal principal,
        SessionAccess access, AppDbContext db, CancellationToken ct)
    {
        await access.RequireOwner(sessionId, principal, ct);
        var count = limit ?? 5;
        if (count is < 1 or > 20)
            throw new ApiException(400, "INVALID_LIMIT", "Укажите limit от 1 до 20.");
        var task = await db.Tasks.AsNoTracking().SingleOrDefaultAsync(
            item => item.Id == taskId && item.SessionId == sessionId, ct)
            ?? throw new ApiException(404, "TASK_NOT_FOUND", "Задача не найдена в этой сессии.");
        var owner = Guid.Parse(principal.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var history = await (from item in db.Tasks.AsNoTracking()
            join session in db.Sessions.AsNoTracking() on item.SessionId equals session.Id
            where session.OwnerId == owner && session.Id != sessionId && session.Status == SessionStatus.COMPLETED
                && item.FinalStoryPoints != null
            orderby session.UpdatedAt descending, item.Id
            select item).Take(1000).ToListAsync(ct);
        var query = Tokenize(task).Distinct(StringComparer.Ordinal).ToArray();
        var documents = history.Select(item =>
        {
            var tokens = Tokenize(item);
            return (Task: item, Length: tokens.Length, Terms: tokens.GroupBy(term => term)
                .ToDictionary(group => group.Key, group => group.Count(), StringComparer.Ordinal));
        }).ToArray();
        var averageLength = documents.Select(doc => doc.Length).DefaultIfEmpty().Average();
        var weights = query.ToDictionary(term => term, term =>
        {
            var frequency = documents.Count(doc => doc.Terms.ContainsKey(term));
            return Math.Log(1 + (documents.Length - frequency + 0.5) / (frequency + 0.5));
        });
        var items = documents.Select(doc =>
        {
            var score = weights.Sum(weight =>
            {
                return doc.Terms.TryGetValue(weight.Key, out var frequency) ? weight.Value * frequency * 2.2 /
                    (frequency + 1.2 * (0.25 + 0.75 * doc.Length / averageLength)) : 0;
            });
            return new { doc.Task, Score = score };
        }).Where(result => result.Score > 0).OrderByDescending(result => result.Score)
            .ThenBy(result => result.Task.Id).Take(count)
            .Select(result => new { result.Task.Id, result.Task.Title, storyPoints = result.Task.FinalStoryPoints,
                url = result.Task.YoutrackUrl }).ToArray();
        return Results.Ok(new { status = history.Count == 0 ? "unavailable" : "ready", items });
    }

    private static string[] Tokenize(SessionTask task) =>
        Word().Matches($"{task.Title} {task.Description} {string.Join(' ', task.Tags)}".Normalize(NormalizationForm.FormC))
            .Select(match => match.Value.ToLowerInvariant()).ToArray();

    [GeneratedRegex(@"[\p{L}\p{N}]+")]
    private static partial Regex Word();
}
