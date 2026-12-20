import { ApiError } from "../src/api/client/error";
import type { PendingRoomCommand } from "../src/hooks/collaboration/round-recovery";
import { guestVotedRoom, nextTaskRoom, preparingRoom } from "./room";
import { csvMapping, csvPreview, csvUpload } from "./workflow";

export const guestAccessDenied = new ApiError(
  "http",
  "SESSION_NOT_FOUND",
  "Комната недоступна.",
  404,
);

export const roomCatchUp = {
  connection: "connected",
  synchronization: "pending",
  snapshot: preparingRoom,
  expectedRevision: nextTaskRoom.revision,
  error: new ApiError("network", "NETWORK_ERROR", "Потеряно соединение с API."),
} as const;

export const pendingGuestVote = {
  command: {
    kind: "vote",
    taskId: guestVotedRoom.round!.taskId,
    roundId: guestVotedRoom.round!.id,
    points: 0,
  },
} satisfies PendingRoomCommand;

export const interruptedCsvMapping = {
  local: { kind: "mapping", file: csvUpload, mapping: csvMapping },
  accepted: {
    preview: csvPreview,
    previewId: csvPreview.previewId,
    mapping: csvMapping,
  },
} as const;

export const historyWithoutMatches = { status: "ready", items: [] } as const;
