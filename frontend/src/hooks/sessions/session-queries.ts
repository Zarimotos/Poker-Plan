import type { QueryClient } from "@tanstack/react-query";
import type { Session } from "../../api/sessions/sessions";
import {
  ApiError,
  isTemporaryFailure,
  isUnavailable,
} from "../../api/client/error";

export type Snapshot<T> =
  { data: T; denied?: never } | { data?: never; denied: ApiError };

export type SessionSnapshot = Snapshot<Session> & { access: symbol };

export const sessionKey = (
  hostId: string | undefined,
  id: string | undefined,
) => ["host", hostId, "sessions", id] as const;

export function sessionAccessChanged() {
  return new ApiError(
    "client",
    "SESSION_ACCESS_CHANGED",
    "Доступ к сессии изменился. Обновите данные.",
  );
}

export function denySession(
  queryClient: QueryClient,
  key: ReturnType<typeof sessionKey>,
  denied: ApiError,
  cancelRead = true,
) {
  if (cancelRead)
    void queryClient.cancelQueries({ queryKey: key, exact: true });
  const snapshot: SessionSnapshot = { denied, access: Symbol() };
  queryClient.setQueryData(key, snapshot);
  queryClient.removeQueries({
    queryKey: key,
    predicate: (query) => query.queryKey.length > key.length,
  });
  return snapshot;
}

export async function readSnapshot<T>(
  load: () => Promise<T>,
): Promise<Snapshot<T>> {
  try {
    return { data: await load() };
  } catch (error) {
    // Store a denial instead of the previously readable snapshot.
    if (isUnavailable(error)) return { denied: error };
    throw error;
  }
}

export function snapshotState<T>(
  snapshot: Snapshot<T> | undefined,
  failure: ApiError | null,
) {
  const error = failure ?? snapshot?.denied ?? null;
  const data =
    !error || (!isUnavailable(error) && isTemporaryFailure(error))
      ? snapshot?.data
      : undefined;
  return { data, error, isStale: data !== undefined && error !== null };
}

export function requireFresh<T>(
  snapshot: Snapshot<T> | undefined,
  error: ApiError | null,
): T {
  if (snapshot?.denied) throw snapshot.denied;
  if (error) throw error;
  if (snapshot?.data !== undefined) return snapshot.data;
  throw new ApiError(
    "client",
    "SESSION_NOT_READY",
    "Обновите данные перед выполнением действия.",
  );
}
