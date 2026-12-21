import { z } from "zod";
import type { RoomSnapshot } from "../../api/collaboration/room";

const task = z.object({ taskId: z.uuid() });
const round = task.extend({ roundId: z.uuid() });
const points = round.extend({ points: z.number() });
const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("start") }),
  z.object({ kind: z.literal("complete") }),
  task.extend({ kind: z.literal("open") }),
  round.extend({ kind: z.literal("reveal") }),
  points.extend({ kind: z.literal("vote") }),
  points.extend({ kind: z.literal("finalize") }),
]);
export type RoomCommand = z.infer<typeof schema>;

const stored = z.object({
  command: schema,
  revision: z.number().int().nonnegative().optional(),
});
export type PendingRoomCommand = z.infer<typeof stored>;
const memory = new Map<string, PendingRoomCommand | null>();

export function readRoomCommand(scope: string) {
  if (memory.has(scope)) return memory.get(scope) ?? null;
  try {
    return (
      stored.safeParse(JSON.parse(sessionStorage.getItem(scope) ?? "null"))
        .data ?? null
    );
  } catch {
    return null;
  }
}
export function saveRoomCommand(
  scope: string,
  value: PendingRoomCommand | null,
) {
  memory.set(scope, value);
  try {
    if (value) sessionStorage.setItem(scope, JSON.stringify(value));
    else sessionStorage.removeItem(scope);
  } catch {
    // Recovery still works in this page when browser storage is disabled.
  }
}

export function commandResolution(
  room: RoomSnapshot,
  pending: PendingRoomCommand,
) {
  if (pending.revision !== undefined && room.revision < pending.revision)
    return "awaiting-revision";
  const command = pending.command;
  if (command.kind === "start")
    return room.status === "CREATED" || room.status === "TASKS_IMPORTED"
      ? "retry"
      : "resolved";
  if (command.kind === "complete")
    return room.status === "COMPLETED" ? "resolved" : "retry";
  if (
    command.kind === "finalize" &&
    room.lastCompletedRound?.id === command.roundId
  ) {
    return room.lastCompletedRound.finalStoryPoints === command.points
      ? "resolved"
      : "superseded";
  }
  if (room.currentTask?.id !== command.taskId) return "superseded";
  if (command.kind === "open") return room.round ? "resolved" : "retry";
  if (room.round?.id !== command.roundId) return "superseded";
  if (command.kind === "vote") {
    if (room.round.ownVote !== null)
      return room.round.ownVote === command.points ? "resolved" : "superseded";
    return room.round.phase === "VOTING" ? "retry" : "superseded";
  }
  if (command.kind === "reveal")
    return room.round.phase === "VOTING" ? "retry" : "resolved";
  return room.round.phase === "REVEALED" ? "retry" : "superseded";
}
