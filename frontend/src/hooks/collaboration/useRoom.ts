import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ApiError } from "../../api/client/error";
import { roomApi } from "../../api/collaboration/room";
import type { RoomRole, RoomSnapshot } from "../../api/collaboration/room";
import { sessionIdSchema } from "../../api/sessions/sessions";
import { connectSession } from "../../realtime/session-connection";
import type { ConnectionState } from "../../realtime/session-connection";
import { useAuthContext } from "../auth/auth-context";
import { forgetGuest, guestToken, readGuest } from "./guest-access";
import {
  newerRoom,
  nextRevision,
  roomAccessLost,
  roomActions,
  roomView,
} from "./room-state";

function createRoomRevision(scope: readonly unknown[]) {
  let wanted = -1;
  return {
    scope,
    wanted: () => wanted,
    expect(revision: number, observed: number) {
      const next = nextRevision(wanted, revision, observed);
      if (next === wanted) return undefined;
      wanted = next;
      return wanted;
    },
  };
}

const invalidRoom = () =>
  new ApiError("client", "ROOM_NOT_AVAILABLE", "Нет доступа к комнате.", 401);

export function useRoom(sessionId: string | undefined, role: RoomRole) {
  const { auth, runAsHost, hostConnectionVersion } = useAuthContext();
  const id = sessionIdSchema.safeParse(sessionId).data?.toLowerCase();
  const guest = role === "PARTICIPANT" && id ? readGuest(id) : undefined;
  const actor = role === "HOST" ? auth.user?.id : guest?.participantId;
  const expiresAt = guest?.expiresAt;
  const [openedAt] = useState(Date.now);
  const [expiredAt, setExpiredAt] = useState(0);
  const expired =
    !!expiresAt && (expiresAt <= openedAt || expiredAt === expiresAt);
  const client = useQueryClient();
  const key = useMemo(
    () => ["room", role, actor, id] as const,
    [role, actor, id],
  );
  const sync = useMemo(() => createRoomRevision(key), [key]);
  const active = useRef<typeof key | null>(null);
  useLayoutEffect(() => {
    active.current = key;
    return () => {
      active.current = null;
    };
  }, [key]);
  const isActive = useCallback(() => active.current === key, [key]);
  const [target, setTarget] = useState<{
    scope: typeof sync;
    revision: number;
  }>();
  const [transport, setTransport] = useState<{
    scope: typeof sync;
    status: ConnectionState;
  }>();
  const connection =
    transport?.scope === sync ? transport.status : "connecting";
  const [restart, setRestart] = useState(0);

  const request = useCallback(
    async <T>(load: (token: string, id: string) => Promise<T>) => {
      if (!id || !actor || expired) throw invalidRoom();
      if (role === "HOST") return runAsHost((token) => load(token, id));
      return load(guestToken(id, actor), id);
    },
    [id, actor, expired, role, runAsHost],
  );

  const query = useQuery<RoomSnapshot | null, ApiError>({
    queryKey: key,
    enabled: !!id && !!actor && !expired,
    retry: (count, error) => count < 2 && !roomAccessLost(error),
    retryDelay: (attempt) => (attempt + 1) * 350,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    refetchInterval: (entry) =>
      entry.state.data === null || roomAccessLost(entry.state.error)
        ? false
        : entry.state.data?.history?.status === "updating"
          ? 2000
          : connection !== "connected" ||
              entry.state.error ||
              (entry.state.data?.revision ?? -1) < sync.wanted()
            ? 15_000
            : false,
    queryFn: async ({ signal }) => {
      try {
        const incoming = await request((token, session) =>
          roomApi.state(token, session, signal),
        );
        signal.throwIfAborted();
        if (
          incoming.role !== role ||
          incoming.participantId !== actor ||
          incoming.sessionId !== id
        ) {
          throw new ApiError(
            "client",
            "ROOM_IDENTITY_CHANGED",
            "Идентичность комнаты изменилась.",
            403,
          );
        }
        const snapshot = newerRoom(
          client.getQueryData<RoomSnapshot | null>(key),
          incoming,
        );
        if (snapshot.revision < sync.wanted()) {
          throw new ApiError(
            "client",
            "ROOM_REVISION_PENDING",
            "Ожидаем актуальную версию комнаты.",
          );
        }
        return snapshot;
      } catch (error) {
        if (roomAccessLost(error) && !signal.aborted) {
          if (guest) forgetGuest(guest);
          client.setQueryData(key, null);
          client.removeQueries({
            queryKey: key,
            predicate: (entry) => entry.queryKey.length > key.length,
          });
        }
        throw error;
      }
    },
  });
  const denied =
    expired ||
    !id ||
    !actor ||
    query.data === null ||
    roomAccessLost(query.error);
  const snapshot = denied ? undefined : (query.data ?? undefined);
  const error = query.error ?? (denied ? invalidRoom() : null);
  const refetch = query.refetch;
  const refresh = useCallback(async () => {
    if (!isActive()) throw invalidRoom();
    const result = await refetch();
    if (!isActive()) throw invalidRoom();
    if (result.error) throw result.error;
    if (!result.data) throw invalidRoom();
    return result.data;
  }, [isActive, refetch]);

  useEffect(() => {
    if (!expiresAt || expired) return;
    const timeout = setTimeout(
      () => setExpiredAt(expiresAt),
      Math.max(0, expiresAt - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [expiresAt, expired]);

  useEffect(() => {
    if (!denied) return;
    client.removeQueries({
      queryKey: key,
      predicate: (entry) => entry.queryKey.length > key.length,
    });
    if (expired) client.setQueryData(key, null);
  }, [client, denied, expired, key]);

  const expectRevision = useCallback(
    (revision: number) => {
      if (!isActive()) return;
      const observed =
        client.getQueryData<RoomSnapshot | null>(key)?.revision ?? -1;
      const next = sync.expect(revision, observed);
      if (next !== undefined) setTarget({ scope: sync, revision: next });
    },
    [client, isActive, key, sync],
  );

  const required = target?.scope === sync ? target.revision : -1;
  const revision = snapshot?.revision ?? -1;
  useEffect(() => {
    if (denied || required <= revision) return;
    const timer = setTimeout(() => void refresh().catch(() => {}), 50);
    return () => clearTimeout(timer);
  }, [denied, required, revision, refresh]);

  const version = role === "HOST" ? hostConnectionVersion : 0;
  const canConnect = !!snapshot && !denied;
  useEffect(() => {
    if (!id || !canConnect) return;
    const verify = () => {
      void refresh().catch(() => {});
    };
    return connectSession(id, () => request(async (token) => token), {
      status: (status) => setTransport({ scope: sync, status }),
      changed: expectRevision,
      subscribed: verify,
      verify,
    });
  }, [
    id,
    canConnect,
    sync,
    version,
    request,
    refresh,
    expectRevision,
    restart,
  ]);

  const fresh =
    !!snapshot &&
    query.isFetchedAfterMount &&
    !error &&
    query.failureCount === 0 &&
    revision >= required;
  const synchronization = denied ? "denied" : fresh ? "current" : "pending";
  const view = snapshot ? roomView(snapshot) : undefined;
  return {
    id,
    key,
    actor,
    role,
    isActive,
    request,
    expectRevision,
    refresh,
    reconnect() {
      setRestart((value) => value + 1);
      return refresh();
    },
    snapshot,
    error,
    denied,
    connection: denied ? ("disconnected" as const) : connection,
    synchronization,
    isLoading: !denied && query.isLoading,
    isRefreshing: query.isFetching,
    isStale:
      !!snapshot && (!fresh || query.isFetching || connection !== "connected"),
    fresh,
    actions: roomActions(snapshot, fresh),
    view,
    current() {
      const entry = client.getQueryState<RoomSnapshot | null>(key);
      if (!entry?.data || entry.error || entry.data.revision < sync.wanted())
        return undefined;
      return entry.data;
    },
  };
}

export type RoomContract = ReturnType<typeof useRoom>;
