import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, isOutcomeUncertain } from "../../api/client/error";
import { invitationsApi } from "../../api/collaboration/invitations";
import { historyApi, rejectedHistoryReport } from "../../api/history/history";
import { downloadExport, fetchExport } from "../../api/import/export";
import { workflowApi } from "../../api/sessions/workflow";
import { roomAccessLost } from "./room-state";
import type { RoomContract } from "./useRoom";
import { useRoomMutation } from "./useRoomMutation";

function checked<T>(room: RoomContract, action: () => Promise<T>) {
  return action().catch((error: unknown) => {
    if (
      roomAccessLost(error) ||
      (error instanceof ApiError &&
        ["TASK_NOT_CURRENT", "HISTORY_CHANGED"].includes(error.code))
    ) {
      void room.refresh().catch(() => {});
    }
    throw error;
  });
}

function requireAction(allowed: boolean) {
  if (!allowed)
    throw new ApiError(
      "client",
      "ROOM_ACTION_UNAVAILABLE",
      "Действие недоступно. Проверьте состояние комнаты.",
    );
}

export function useSimilarTasks(room: RoomContract) {
  const history = room.snapshot?.history;
  const taskId =
    history?.version && history.status !== "updating"
      ? room.snapshot?.currentTask?.id
      : undefined;
  const query = useQuery({
    queryKey: [
      ...room.key,
      "similar",
      taskId,
      history?.version,
      history?.revision,
    ],
    enabled: !!taskId,
    queryFn: ({ signal }) =>
      checked(room, () =>
        room.request((token, id) => {
          if (!taskId || !history)
            throw new ApiError(
              "client",
              "NO_CURRENT_TASK",
              "Нет текущей задачи.",
            );
          return historyApi
            .similar(token, id, taskId, signal, history.version)
            .then((result) => {
              if (
                result.taskId !== taskId ||
                result.historyVersion !== history.version ||
                result.historyRevision !== history.revision
              )
                throw new ApiError(
                  "client",
                  "HISTORY_CHANGED",
                  "Эталоны изменились. Обновляем комнату.",
                );
              return result;
            });
        }),
      ),
    retry: false,
  });
  return {
    data: taskId ? query.data : undefined,
    error: taskId ? query.error : null,
    isLoading: !!taskId && query.isLoading,
    refresh: query.refetch,
  };
}

export function useHistory(room: RoomContract) {
  const permitted = !!room.snapshot && room.role === "HOST";
  const version = room.snapshot?.history?.version;
  const key = [...room.key, "history", version];
  const client = useQueryClient();
  const query = useQuery({
    queryKey: key,
    enabled: permitted,
    queryFn: ({ signal }) =>
      checked(room, () =>
        room.request((token, id) => historyApi.read(token, id, signal)),
      ),
  });
  const mutation = useRoomMutation(room, async (file: File | null) => {
    requireAction(room.actions.editHistory);
    try {
      const report = await checked(room, () =>
        room.request(async (token, id) => {
          if (file) return historyApi.replace(token, id, file, version);
          await historyApi.remove(token, id, version);
          return null;
        }),
      );
      await client.cancelQueries({ queryKey: key, exact: true });
      if (version !== undefined) await room.refresh();
      else if (room.isActive()) client.setQueryData(key, report);
      else void client.invalidateQueries({ queryKey: key, exact: true });
      return report;
    } catch (error) {
      if (version !== undefined) void room.refresh().catch(() => {});
      if (isOutcomeUncertain(error))
        await client.invalidateQueries({ queryKey: key, exact: true });
      if (error instanceof ApiError && error.code === "HISTORY_LOCKED")
        void room.refresh().catch(() => {});
      throw error;
    }
  });
  return {
    report: permitted ? query.data : undefined,
    rejectedReport: permitted
      ? rejectedHistoryReport(mutation.error)
      : undefined,
    isLoading: permitted && query.isLoading,
    isRefreshing: permitted && query.isFetching,
    error: permitted ? (mutation.error ?? query.error) : null,
    isPending: mutation.isPending,
    canEdit: room.actions.editHistory && !mutation.isPending,
    replace: (file: File) => mutation.mutateAsync(file),
    remove: () => mutation.mutateAsync(null),
    refresh: query.refetch,
  };
}

export function useInvitation(room: RoomContract) {
  const mutation = useRoomMutation(room, async () => {
    requireAction(room.actions.invite);
    return checked(room, () => room.request(invitationsApi.create));
  });
  const data =
    room.snapshot?.status !== "COMPLETED" && room.snapshot
      ? mutation.data
      : undefined;
  return {
    invitation: data && {
      code: data.inviteCode,
      url: new URL(data.invitePath, window.location.origin).href,
    },
    canCreate: room.actions.invite && !mutation.isPending,
    isPending: mutation.isPending,
    error: mutation.error,
    create: () => mutation.mutateAsync(undefined),
  };
}

export function useRoomQueue(room: RoomContract) {
  const enabled =
    !!room.snapshot &&
    room.role === "HOST" &&
    room.snapshot.status !== "CREATED";
  const query = useQuery({
    queryKey: [...room.key, "queue", room.snapshot?.status],
    enabled,
    queryFn: ({ signal }) =>
      checked(room, () =>
        room.request((token, id) => workflowApi.queue(token, id, signal)),
      ),
  });
  return {
    data: enabled ? query.data : undefined,
    error: enabled ? query.error : null,
    isLoading: enabled && query.isLoading,
    refresh: query.refetch,
  };
}

export function useRoomSummary(room: RoomContract, active: boolean) {
  const snapshot = room.snapshot;
  const allowed =
    !!snapshot && (room.role === "HOST" || snapshot.status === "COMPLETED");
  const query = useQuery({
    queryKey: [...room.key, "summary", snapshot?.status, snapshot?.revision],
    enabled: active && allowed,
    queryFn: ({ signal }) =>
      checked(room, () =>
        room.request((token, id) => workflowApi.summary(token, id, signal)),
      ),
  });
  const exported = useRoomMutation(room, async () => {
    requireAction(room.actions.export);
    const file = await checked(room, () => room.request(fetchExport));
    if (room.isActive()) downloadExport(file);
  });
  return {
    allowed,
    data: allowed && active ? query.data : undefined,
    isLoading: allowed && active && query.isLoading,
    error: allowed && active ? query.error : null,
    refresh: query.refetch,
    canExport: room.actions.export && !exported.isPending,
    exportCsv: () => exported.mutateAsync(undefined),
    exportError: exported.error,
    isExporting: exported.isPending,
  };
}
