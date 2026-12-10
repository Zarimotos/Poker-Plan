using System.Security.Claims;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Features.Collaboration;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Estimation;

internal static partial class HistoricalTasks
{
    public static async Task<IResult> Find(Guid sessionId, Guid taskId, int? limit, ClaimsPrincipal principal,
        AppDbContext db, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var session = await db.Sessions.AsNoTracking().SingleOrDefaultAsync(item => item.Id == sessionId, ct)
            ?? throw new ApiException(404, "SESSION_NOT_FOUND", "Сессия не найдена.");
        RoomAccess.RequireMember(session, principal);
        var count = limit ?? 5;
        if (count is < 1 or > 5)
            throw new ApiException(400, "INVALID_LIMIT", "Укажите limit от 1 до 5.");
        var task = session.Status == SessionStatus.IN_PROGRESS ? await db.Tasks.AsNoTracking()
            .Where(item => item.SessionId == sessionId && item.FinalStoryPoints == null)
            .OrderBy(item => item.Position).FirstOrDefaultAsync(ct) : null;
        if (task is null || task.Id != taskId)
            throw new ApiException(409, "TASK_NOT_CURRENT", "Эталоны доступны для текущей оцениваемой задачи.");
        var state = await db.History.AsNoTracking().SingleOrDefaultAsync(item => item.SessionId == sessionId, ct);
        await tx.CommitAsync(ct);
        if (state is null) return Results.Ok(new { status = "unavailable", items = Array.Empty<object>() });
        var history = HistoryManagement.Deserialize(state).Tasks;
        var query = Tokenize(task.Title, task.Description, task.Tags).Distinct(StringComparer.Ordinal).ToArray();
        var documents = history.Select(item =>
        {
            var tokens = Tokenize(item.Title, item.Description, item.Tags);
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
            .Select(result => new { result.Task.Id, result.Task.Title, result.Task.Description,
                result.Task.StoryPoints, result.Task.Url }).ToArray();
        return Results.Ok(new { status = "ready", items });
    }

    private static string[] Tokenize(string title, string? description, string[] tags) =>
        Word().Matches($"{title} {description} {string.Join(' ', tags)}".Normalize(NormalizationForm.FormC))
            .Select(match => match.Value.ToLowerInvariant()).ToArray();

    [GeneratedRegex(@"[\p{L}\p{N}]+")]
    private static partial Regex Word();
}
