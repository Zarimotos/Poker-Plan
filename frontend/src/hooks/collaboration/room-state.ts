import { ApiError } from "../../api/client/error";
import type { RoomSnapshot } from "../../api/collaboration/room";

export function roomAccessLost(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.status === 401 ||
      error.status === 403 ||
      error.code === "SESSION_NOT_FOUND")
  );
}

export function newerRoom(
  current: RoomSnapshot | null | undefined,
  incoming: RoomSnapshot,
) {
  return current && current.revision > incoming.revision ? current : incoming;
}

export function nextRevision(current: number, event: number, observed: number) {
  return event > observed && event > current ? event : current;
}

export type RoomView =
  | "empty"
  | "preparing"
  | "lobby"
  | "completed"
  | "all-estimated"
  | "next-task"
  | "waiting-round"
  | "discussion"
  | "round-completed"
  | "voting"
  | "waiting-reveal";

export function roomView(room: RoomSnapshot): RoomView {
  if (room.status === "CREATED") return "preparing";
  if (room.status === "TASKS_IMPORTED") return "lobby";
  if (room.status === "COMPLETED") return "completed";
  if (!room.currentTask)
    return room.progress.totalTasks ? "all-estimated" : "empty";
  if (!room.round)
    return room.lastCompletedRound ? "next-task" : "waiting-round";
  if (room.round.phase === "REVEALED") return "discussion";
  if (room.round.phase === "FINALIZED") return "round-completed";
  return room.round.ownVote === null ? "voting" : "waiting-reveal";
}

export function roomActions(room: RoomSnapshot | undefined, fresh: boolean) {
  const host = fresh && room?.role === "HOST";
  const active = fresh && room?.status === "IN_PROGRESS";
  return {
    invite: host && room.status !== "COMPLETED",
    editHistory:
      host &&
      (room.history?.canUpload ??
        (room.status === "CREATED" || room.status === "TASKS_IMPORTED")),
    start: host && (room.queue?.canStart ?? room.status === "TASKS_IMPORTED"),
    open: host && active && room.canOpenRound,
    vote:
      active && room.round?.phase === "VOTING" && room.round.ownVote === null,
    reveal:
      host &&
      active &&
      room.round?.phase === "VOTING" &&
      room.participants.some((p) => p.hasVoted),
    finalize: host && active && room.round?.phase === "REVEALED",
    complete:
      host &&
      active &&
      (room.queue?.canComplete ?? true) &&
      room.progress.totalTasks > 0 &&
      room.progress.estimatedTasks === room.progress.totalTasks,
    export:
      host && (room.queue?.canExport ?? true) && room.status === "COMPLETED",
  };
}
