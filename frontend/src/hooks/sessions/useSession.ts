import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../api/client/error";
import { sessionIdSchema, sessionsApi } from "../../api/sessions/sessions";
import type { Session } from "../../api/sessions/sessions";
import { useAuthContext } from "../auth/auth-context";
import {
  discardSessionResources,
  readSnapshot,
  sessionKey,
  snapshotState,
} from "./session-queries";
import type { Snapshot } from "./session-queries";

export type { Session, SessionStatus } from "../../api/sessions/sessions";

const invalidId = new ApiError(
  "client",
  "INVALID_SESSION_ID",
  "Укажите корректный UUID сессии.",
);

export function useSession(sessionId: string | undefined) {
  const { auth, runAsHost } = useAuthContext();
  const queryClient = useQueryClient();
  const parsed = sessionIdSchema.safeParse(sessionId);
  const id = parsed.success ? parsed.data.toLowerCase() : undefined;
  const enabled = auth.status === "authenticated" && id !== undefined;
  const key = sessionKey(auth.user?.id, id);
  const query = useQuery<Snapshot<Session>, ApiError>({
    queryKey: key,
    queryFn: async ({ signal }) => {
      if (!id) throw invalidId;
      const result = await readSnapshot(() =>
        runAsHost((token) => sessionsApi.get(token, id, signal)),
      );
      if (result.denied) discardSessionResources(queryClient, key);
      return result;
    },
    enabled,
  });

  const error = sessionId !== undefined && !id ? invalidId : null;
  const state = enabled
    ? snapshotState(query.data, query.error)
    : { data: undefined, error, isStale: false };
  return {
    ...state,
    isLoading: enabled && query.isLoading,
    isRefreshing: enabled && query.isRefetching,
    async refresh() {
      if (!enabled) return undefined;
      const result = (await query.refetch({ throwOnError: true })).data;
      if (result?.denied) throw result.denied;
      return result?.data;
    },
  };
}
