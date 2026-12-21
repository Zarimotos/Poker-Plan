import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ApiError, isOutcomeUncertain } from "../../api/client/error";
import { roomApi } from "../../api/collaboration/room";
import { workflowApi } from "../../api/sessions/workflow";
import { roomActions, roomAccessLost } from "./room-state";
import {
  commandResolution,
  readRoomCommand,
  saveRoomCommand,
} from "./round-recovery";
import type { PendingRoomCommand, RoomCommand } from "./round-recovery";
import type { RoomContract } from "./useRoom";
import { useRoomMutation } from "./useRoomMutation";

const unavailable = () =>
  new ApiError(
    "client",
    "ROOM_ACTION_UNAVAILABLE",
    "Действие недоступно для текущего состояния комнаты.",
  );
const advanced = () =>
  new ApiError(
    "client",
    "ROOM_COMMAND_SUPERSEDED",
    "Команда относится к уже закрытому раунду или предыдущей задаче.",
  );

async function dispatch(
  token: string,
  id: string,
  command: RoomCommand,
  expectedRevision: number,
) {
  switch (command.kind) {
    case "start":
      await workflowApi.start(token, id);
      return;
    case "complete":
      await workflowApi.complete(token, id);
      return;
    case "open":
      return (await roomApi.open(token, id, command.taskId, expectedRevision))
        .revision;
    case "vote":
      return (await roomApi.vote(token, id, command.roundId, command.points))
        .revision;
    case "reveal":
      return (await roomApi.reveal(token, id, command.roundId)).revision;
    case "finalize":
      return (
        await roomApi.finalize(token, id, command.roundId, command.points)
      ).revision;
  }
}

const activeScopes = new Set<string>();

export function useRoomCommands(room: RoomContract) {
  const client = useQueryClient();
  const scope = "planning-poker.command.v1." + room.key.join(".");
  const [checkpoint, setCheckpoint] = useState<{
    scope: string;
    value: PendingRoomCommand | null;
  }>();
  const pending =
    checkpoint?.scope === scope ? checkpoint.value : readRoomCommand(scope);
  const [recoveryError, setRecoveryError] = useState<{
    scope: string;
    error: ApiError;
  }>();

  const { snapshot, expectRevision, isActive } = room;
  useEffect(() => {
    if (pending?.revision !== undefined) expectRevision(pending.revision);
  }, [expectRevision, pending?.revision]);

  useEffect(() => {
    if (!room.fresh || !snapshot || !pending || activeScopes.has(scope)) return;
    const outcome = commandResolution(snapshot, pending);
    if (outcome === "resolved" || outcome === "superseded") {
      saveRoomCommand(scope, null);
      // The visible state is already known from the cache. Update the recovery UI.
      queueMicrotask(() => {
        if (!isActive()) return;
        setCheckpoint({ scope, value: null });
        if (outcome === "superseded")
          setRecoveryError({ scope, error: advanced() });
      });
    }
  }, [scope, room.fresh, snapshot, pending, isActive]);

  const mutation = useRoomMutation(
    room,
    async (input: RoomCommand | "recover") => {
      if (activeScopes.has(scope)) throw unavailable();
      activeScopes.add(scope);
      setRecoveryError(undefined);
      const store = (value: PendingRoomCommand | null) => {
        saveRoomCommand(scope, value);
        if (isActive()) setCheckpoint({ scope, value });
      };
      try {
        const saved = readRoomCommand(scope);
        if (input !== "recover" && saved)
          throw new ApiError(
            "client",
            "ROOM_RECOVERY_REQUIRED",
            "Сначала проверьте результат предыдущей команды.",
          );
        if (input === "recover" && !saved) throw unavailable();

        const current =
          input === "recover" ? await room.refresh() : room.current();
        if (!current || (input !== "recover" && !room.fresh))
          throw unavailable();
        let command: RoomCommand;
        if (input === "recover") {
          if (!saved) throw unavailable();
          const resolution = commandResolution(current, saved);
          if (resolution === "awaiting-revision")
            throw new ApiError(
              "client",
              "ROOM_REVISION_PENDING",
              "Ожидаем актуальную версию комнаты.",
            );
          if (resolution !== "retry") {
            store(null);
            if (resolution === "superseded") throw advanced();
            return;
          }
          command = saved.command;
        } else {
          command = input;
        }

        if (
          !roomActions(current, true)[command.kind] ||
          ("taskId" in command && command.taskId !== current.currentTask?.id) ||
          ("roundId" in command && command.roundId !== current.round?.id) ||
          ("points" in command &&
            !current.storyPointScale.includes(command.points))
        )
          throw unavailable();

        store({ command });
        let revision: number | undefined;
        try {
          revision = await room.request((token, id) =>
            dispatch(token, id, command, current.revision),
          );
        } catch (error) {
          if (isOutcomeUncertain(error)) {
            const actual = await room.refresh().catch(() => undefined);
            if (
              actual &&
              commandResolution(actual, { command }) === "resolved"
            ) {
              store(null);
              void client.invalidateQueries({
                queryKey: ["host", room.actor, "session-list"],
              });
              return;
            }
          } else {
            store(null);
            if (
              roomAccessLost(error) ||
              (error instanceof ApiError && error.status === 409)
            )
              void room.refresh().catch(() => {});
          }
          throw error;
        }
        if (revision !== undefined) {
          room.expectRevision(revision);
          store({ command, revision });
        }
        const updated = await room.refresh();
        const resolution = commandResolution(updated, { command, revision });
        if (resolution === "resolved" || resolution === "superseded") {
          store(null);
          if (resolution === "superseded") throw advanced();
        } else {
          throw new ApiError(
            "client",
            "ROOM_REVISION_PENDING",
            "Команда принята. Ожидаем актуальное состояние.",
          );
        }
        void client.invalidateQueries({
          queryKey: ["host", room.actor, "session-list"],
        });
      } finally {
        activeScopes.delete(scope);
      }
    },
  );
  const taskId = snapshot?.currentTask?.id;
  const roundId = snapshot?.round?.id;
  function inRound(kind: "vote" | "finalize", points: number) {
    if (!roundId || !taskId) return Promise.reject(unavailable());
    return mutation.mutateAsync({ kind, taskId, roundId, points });
  }
  const enabled = !pending && !mutation.isPending;
  return {
    actions: roomActions(snapshot, room.fresh && enabled),
    pending: mutation.isPending ? mutation.variables : null,
    error:
      mutation.error ??
      (recoveryError?.scope === scope ? recoveryError.error : null),
    recovery: room.snapshot ? pending?.command.kind : undefined,
    recover: () => mutation.mutateAsync("recover"),
    start: () => mutation.mutateAsync({ kind: "start" }),
    complete: () => mutation.mutateAsync({ kind: "complete" }),
    open: () =>
      taskId
        ? mutation.mutateAsync({ kind: "open", taskId })
        : Promise.reject(unavailable()),
    vote: (points: number) => inRound("vote", points),
    finalize: (points: number) => inRound("finalize", points),
    reveal: () =>
      roundId && taskId
        ? mutation.mutateAsync({ kind: "reveal", roundId, taskId })
        : Promise.reject(unavailable()),
  };
}
