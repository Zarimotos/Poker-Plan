import { useEffect, useSyncExternalStore } from "react";
import { isUnavailable } from "../../api/client/error";
import type { Session } from "../../api/sessions/sessions";
import { hostSessionPath } from "../../app/paths";
import { useAuth } from "../auth/useAuth";
import {
  readLastSession,
  subscribeToLastSession,
  writeLastSession,
} from "./last-session-storage";
import { useSession } from "./useSession";

export function useRememberSession(session: Session | undefined) {
  const { user } = useAuth();
  useEffect(() => {
    if (user && session?.ownerId === user.id)
      writeLastSession(user.id, session.id);
  }, [session, user]);
}

export function useLastSession() {
  const { user } = useAuth();
  const hostId = user?.id;
  const lastSessionId = useSyncExternalStore(subscribeToLastSession, () =>
    hostId ? readLastSession(hostId) : null,
  );
  const { data, error, isLoading, isRefreshing, refresh } = useSession(
    lastSessionId ?? undefined,
  );

  function forgetUnavailable() {
    if (hostId && readLastSession(hostId) === lastSessionId)
      writeLastSession(hostId, null);
  }

  return {
    lastSessionId,
    session: error ? undefined : data,
    isChecking: isLoading || isRefreshing,
    error,
    async resolveLastSession(): Promise<string | null> {
      if (!hostId || !lastSessionId) return null;
      try {
        const fresh = await refresh();
        return fresh?.ownerId === hostId ? hostSessionPath(fresh) : null;
      } catch (failure) {
        if (isUnavailable(failure)) {
          forgetUnavailable();
          return null;
        }
        throw failure;
      }
    },
  };
}
