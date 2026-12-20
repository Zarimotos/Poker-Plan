using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Estimation;

internal sealed record QueueAvailability(
    string State, bool CanImport, bool CanStart, bool CanAddTask, bool CanReorder, bool CanSkip,
    bool CanComplete, bool CanExport)
{
    public static QueueAvailability For(SessionStatus status, int total, int estimated, bool isHost)
    {
        var active = status == SessionStatus.IN_PROGRESS;
        var pending = total - estimated;
        var waiting = active ? Math.Max(0, pending - 1) : pending;
        var editable = isHost && status is SessionStatus.TASKS_IMPORTED or SessionStatus.IN_PROGRESS;
        return new QueueAvailability(
            State: total == 0 ? "empty" : pending == 0 ? "exhausted" : "pending",
            CanImport: isHost && status == SessionStatus.CREATED,
            CanStart: isHost && status is SessionStatus.CREATED or SessionStatus.TASKS_IMPORTED,
            CanAddTask: editable,
            CanReorder: editable && waiting >= 2,
            CanSkip: isHost && active && pending >= 2,
            CanComplete: isHost && active && total > 0 && pending == 0,
            CanExport: isHost && status == SessionStatus.COMPLETED);
    }
}
