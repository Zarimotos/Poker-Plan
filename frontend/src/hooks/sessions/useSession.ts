import { useQuery } from "@tanstack/react-query";
import { ApiError } from "../../api/client/error";
import { sessionIdSchema, sessionsApi } from "../../api/sessions/sessions";
import type { Session } from "../../api/sessions/sessions";
import { useAuthContext } from "../auth/auth-context";

export type { Session, SessionStatus } from "../../api/sessions/sessions";

const invalidId = new ApiError(
  "client",
  "INVALID_SESSION_ID",
  "Укажите корректный UUID сессии.",
);

export function useSession(sessionId: string | undefined) {
  const { auth, runAsHost } = useAuthContext();
  const parsed = sessionIdSchema.safeParse(sessionId);
  const id = parsed.success ? parsed.data.toLowerCase() : undefined;
  const enabled = auth.status === "authenticated" && id !== undefined;
  const query = useQuery<Session, ApiError>({
    queryKey: ["host", auth.user?.id, "sessions", id],
    queryFn: ({ signal }) => {
      if (!id) throw invalidId;
      return runAsHost((token) => sessionsApi.get(token, id, signal));
    },
    enabled,
  });

  return {
    data: enabled ? query.data : undefined,
    error:
      sessionId !== undefined && !id ? invalidId : enabled ? query.error : null,
    isLoading: enabled && query.isLoading,
    isRefreshing: enabled && query.isRefetching,
    async refresh() {
      if (!enabled) return undefined;
      return (await query.refetch({ throwOnError: true })).data;
    },
  };
}
