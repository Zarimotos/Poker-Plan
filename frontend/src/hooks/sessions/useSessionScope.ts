import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../api/client/error";
import type { Session } from "../../api/sessions/sessions";
import { sessionIdSchema } from "../../api/sessions/sessions";
import { useAuthContext } from "../auth/auth-context";
import {
  denySession,
  readSnapshot,
  requireFresh,
  sessionAccessChanged,
  sessionKey,
  snapshotState,
} from "./session-queries";
import type { SessionSnapshot, Snapshot } from "./session-queries";
import { useSession } from "./useSession";

type Resource = "queue" | "current" | "summary";

export function useSessionScope(sessionId: string | undefined) {
  const { auth, runAsHost } = useAuthContext();
  const session = useSession(sessionId);
  const id = sessionIdSchema.safeParse(sessionId).data?.toLowerCase();
  const hostId = auth.user?.id;
  const key = sessionKey(hostId, id);
  const queryClient = useQueryClient();

  function markAccessFailure(error: unknown) {
    if (
      error instanceof ApiError &&
      (error.status === 403 || error.code === "SESSION_NOT_FOUND")
    ) {
      denySession(queryClient, key, error);
    }
  }

  function captureAccess() {
    const snapshot = queryClient.getQueryData<SessionSnapshot>(key);
    requireFresh(snapshot, null);
    return () => {
      const current = queryClient.getQueryData<SessionSnapshot>(key);
      if (!current?.data || current.access !== snapshot?.access) {
        throw sessionAccessChanged();
      }
    };
  }

  async function command<T>(
    operation: (token: string, id: string, session: Session) => Promise<T>,
    commit?: (result: T) => void,
  ) {
    if (!hostId || !id)
      throw new ApiError(
        "client",
        "SESSION_NOT_READY",
        "Откройте доступную сессию.",
      );
    const entry = queryClient.getQueryState<SessionSnapshot, ApiError>(key);
    const current = requireFresh<Session>(
      entry?.isInvalidated ? undefined : entry?.data,
      entry?.error ?? null,
    );
    const assertAccess = captureAccess();
    let result: T;
    try {
      result = await runAsHost((token) => operation(token, id, current));
    } catch (error) {
      assertAccess();
      markAccessFailure(error);
      throw error;
    }
    assertAccess();
    commit?.(result);
    return result;
  }

  function refreshRelated(
    resources: readonly Resource[],
    includeSession = true,
  ) {
    const keys = resources.map((resource) =>
      queryClient.invalidateQueries({
        queryKey: [...key, resource],
        exact: true,
      }),
    );
    if (includeSession)
      keys.push(queryClient.invalidateQueries({ queryKey: key, exact: true }));
    return Promise.all(keys);
  }

  function updateSession(data: Session) {
    const snapshot = queryClient.getQueryData<SessionSnapshot>(key);
    if (!snapshot?.data) throw sessionAccessChanged();
    void queryClient.cancelQueries({ queryKey: key, exact: true });
    queryClient.setQueryData<SessionSnapshot>(key, {
      data,
      access: snapshot.access,
    });
  }

  return {
    id,
    hostId,
    key,
    session,
    captureAccess,
    command,
    markAccessFailure,
    queryClient,
    refreshRelated,
    runAsHost,
    updateSession,
  };
}

export function useSessionResource<T>(
  scope: ReturnType<typeof useSessionScope>,
  resource: Resource,
  load: (token: string, id: string, signal: AbortSignal) => Promise<T>,
  active = true,
) {
  const {
    id,
    hostId,
    key,
    session,
    runAsHost,
    markAccessFailure,
    queryClient,
    refreshRelated,
    captureAccess,
  } = scope;
  const resourceKey = [...key, resource];
  const enabled = !!id && !!hostId && !!session.data && active;
  const query = useQuery<Snapshot<T>, ApiError>({
    queryKey: resourceKey,
    queryFn: ({ signal }) =>
      readSnapshot(async () => {
        if (!id)
          throw new ApiError(
            "client",
            "INVALID_SESSION_ID",
            "Укажите корректный UUID сессии.",
          );
        const assertAccess = captureAccess();
        try {
          const result = await runAsHost((token) => load(token, id, signal));
          assertAccess();
          return result;
        } catch (error) {
          assertAccess();
          markAccessFailure(error);
          if (
            error instanceof ApiError &&
            error.code === "SESSION_NOT_IN_PROGRESS"
          ) {
            void refreshRelated([]);
          }
          throw error;
        }
      }),
    enabled,
  });

  const state = enabled
    ? snapshotState(query.data, query.error)
    : {
        data: undefined,
        error: session.data ? null : session.error,
        isStale: false,
      };
  return {
    ...state,
    isStale: state.isStale || (state.data !== undefined && session.isStale),
    error: state.error ?? session.error,
    isLoading: session.isLoading || (enabled && query.isLoading),
    isRefreshing: session.isRefreshing || (enabled && query.isRefetching),
    async refresh() {
      if (!enabled || session.isStale) await session.refresh();
      if (!enabled) return undefined;
      const result = (await query.refetch({ throwOnError: true })).data;
      if (result?.denied) throw result.denied;
      return result?.data;
    },
    requireData() {
      const entry = queryClient.getQueryState<Snapshot<T>, ApiError>(
        resourceKey,
      );
      return requireFresh(
        entry?.isInvalidated ? undefined : entry?.data,
        entry?.error ?? null,
      );
    },
  };
}
