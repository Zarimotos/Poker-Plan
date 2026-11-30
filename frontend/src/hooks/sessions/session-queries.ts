import type { QueryClient } from "@tanstack/react-query";
import {
  ApiError,
  isTemporaryFailure,
  isUnavailable,
} from "../../api/client/error";

export type Snapshot<T> =
  { data: T; denied?: never } | { data?: never; denied: ApiError };

export const sessionKey = (
  hostId: string | undefined,
  id: string | undefined,
) => ["host", hostId, "sessions", id] as const;

export function discardSessionResources(
  queryClient: QueryClient,
  key: ReturnType<typeof sessionKey>,
) {
  queryClient.removeQueries({
    queryKey: key,
    predicate: (query) => query.queryKey.length > key.length,
  });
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
