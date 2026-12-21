import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createQueryClient } from "../src/app/query-client";
import { AuthProvider } from "../src/hooks/auth/AuthProvider";
import { writeHostCredentials } from "../src/hooks/auth/host-session-storage";
import { useRoom } from "../src/hooks/collaboration/useRoom";
import { TaskDetails } from "../src/pages/task-details";
import type { RoomContract } from "../src/hooks/collaboration/useRoom";
import {
  useHistory,
  useInvitation,
  useRoomSummary,
} from "../src/hooks/collaboration/useRoomResources";
import { useJoin } from "../src/hooks/collaboration/useJoin";
import { connectSession } from "../src/realtime/session-connection";
import { useSessionList } from "../src/hooks/sessions/useSessionList";
import { commandResolution } from "../src/hooks/collaboration/round-recovery";
import {
  newerRoom,
  nextRevision,
  roomActions,
  roomView,
} from "../src/hooks/collaboration/room-state";
import {
  guestToken,
  connectGuest,
  readGuest,
  readJoinAttempt,
} from "../src/hooks/collaboration/guest-access";
import { historyApi, rejectedHistoryReport } from "../src/api/history/history";
import { exportFileName, fetchExport } from "../src/api/import/export";
import { hostProfile } from "../fixtures/host";
import {
  guestAccessDenied,
  pendingGuestVote,
  roomCatchUp,
} from "../fixtures/recovery";
import {
  discussionRoom,
  guestId,
  guestVotedRoom,
  nextTaskRoom,
  preparingRoom,
  votingRoom,
} from "../fixtures/room";

vi.mock("../src/realtime/session-connection", () => ({
  connectSession: vi.fn(() => () => {}),
}));

const id = preparingRoom.sessionId;

it.each([votingRoom, guestVotedRoom])(
  "renders long task fields for $role",
  (room) => {
    const title = "Заголовок".repeat(19);
    const description = "Описание ".repeat(70).trim();
    const label = "ДополнительноеПоле".repeat(8);
    const value = "ДлинноеЗначение".repeat(50);
    render(
      <TaskDetails
        task={{
          ...room.currentTask!,
          title,
          description,
          priority: "Высокий",
          notes: "Согласовать",
          tags: ["frontend", "mvp"],
          youtrackUrl: "https://example.test/task",
          attributes: { [label]: value },
        }}
      />,
    );
    expect(screen.getByRole("heading").textContent).toContain(title);
    for (const text of [
      description,
      label,
      value,
      "Высокий",
      "Согласовать",
      "frontend, mvp",
    ])
      expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "https://example.test/task",
    );
  },
);

it.each(["session", "actor"])(
  "scopes late resource mutations to the original %s",
  async (changed) => {
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => {
      release = resolve;
    });
    let active: RoomContract;
    const createRoom = (actor: string, sessionId: string): RoomContract => {
      const snapshot = { ...preparingRoom, participantId: actor, sessionId };
      const room = {
        id: sessionId,
        actor,
        role: "HOST",
        key: ["room", "HOST", actor, sessionId],
        snapshot,
        actions: { ...roomActions(snapshot, true), export: true },
        denied: false,
        isActive: () => active === room,
        refresh: async () => snapshot,
        request: <T,>(load: (token: string, id: string) => Promise<T>) =>
          load(actor, sessionId),
      } as Partial<RoomContract> as RoomContract;
      return room;
    };
    const first = createRoom(hostProfile.id, id);
    const second =
      changed === "session"
        ? createRoom(hostProfile.id, guestId)
        : createRoom(guestId, id);
    active = first;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>(async (url, options) => {
        const path = String(url);
        if (path.endsWith("/invitations")) {
          await delayed;
          return Response.json({
            inviteCode: "ABCDEF",
            invitePath: "/join/0123456789abcdef0123456789abcdef",
          });
        }
        if (options?.method === "PUT" || options?.method === "DELETE") {
          await delayed;
          return Response.json(
            { code: "HISTORY_LOCKED", message: "Old room" },
            { status: 409 },
          );
        }
        if (path.includes("/export")) {
          await delayed;
          return new Response("id,title", {
            headers: { "Content-Type": "text/csv" },
          });
        }
        return Response.json(
          { code: "HISTORY_NOT_FOUND", message: "Absent" },
          { status: 404 },
        );
      }),
    );
    const view = renderHook(
      ({ room }) => ({
        invite: useInvitation(room),
        history: useHistory(room),
        summary: useRoomSummary(room, false),
      }),
      { wrapper: provider(), initialProps: { room: first } },
    );
    let operations!: Promise<PromiseSettledResult<unknown>[]>;
    act(() => {
      operations = Promise.allSettled([
        view.result.current.invite.create(),
        view.result.current.history.remove(),
        view.result.current.summary.exportCsv(),
      ]);
    });
    await waitFor(() => {
      expect(view.result.current.invite.isPending).toBe(true);
      expect(view.result.current.history.isPending).toBe(true);
      expect(view.result.current.summary.isExporting).toBe(true);
    });
    active = second;
    view.rerender({ room: second });
    expect(view.result.current.invite.isPending).toBe(false);
    expect(view.result.current.history.isPending).toBe(false);
    expect(view.result.current.summary.isExporting).toBe(false);
    await act(async () => {
      release();
      const outcomes = await operations;
      expect(outcomes.map((item) => item.status)).toEqual([
        "fulfilled",
        "rejected",
        "fulfilled",
      ]);
    });
    expect(view.result.current.invite.invitation).toBeUndefined();
    expect(view.result.current.history.error).toBeNull();
    expect(view.result.current.summary.exportError).toBeNull();
  },
);
function provider() {
  const client = createQueryClient();
  return function Wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={client}>
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    );
  };
}

function storeHost() {
  writeHostCredentials({
    accessToken: "host-token",
    refreshToken: "refresh",
    expiresAt: Date.now() + 60_000,
  });
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.useRealTimers();
});

it("reconciles after short retries are exhausted on a live SignalR connection", async () => {
  storeHost();
  let reads = 0;
  let offline = false;
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>(async (url) => {
      if (String(url).endsWith("/auth/me")) return Response.json(hostProfile);
      reads++;
      if (offline) throw new TypeError(roomCatchUp.error.message);
      return Response.json(reads === 1 ? roomCatchUp.snapshot : nextTaskRoom);
    }),
  );
  const { result } = renderHook(() => useRoom(id, "HOST"), {
    wrapper: provider(),
  });
  await waitFor(() => expect(connectSession).toHaveBeenCalledTimes(1));
  const callbacks = vi.mocked(connectSession).mock.calls[0]![2];
  vi.useFakeTimers();
  offline = true;
  await act(async () => {
    callbacks.status(roomCatchUp.connection);
    callbacks.subscribed();
    await vi.advanceTimersByTimeAsync(1_100);
  });
  await act(async () => vi.advanceTimersByTimeAsync(5));
  expect(reads).toBe(4);
  expect(result.current.synchronization).toBe("pending");
  expect(result.current.snapshot?.revision).toBe(roomCatchUp.snapshot.revision);
  offline = false;
  await act(async () => vi.advanceTimersByTimeAsync(15_100));
  expect(result.current.snapshot?.revision).toBe(roomCatchUp.expectedRevision);
  expect(result.current.connection).toBe("connected");
  expect(result.current.synchronization).toBe("current");
  await act(async () => vi.advanceTimersByTimeAsync(15_100));
  expect(reads).toBe(5);
});

it("keeps a zero vote, locks edits, and tracks separate final SP on the previous task", () => {
  expect(roomView(votingRoom)).toBe("voting");
  expect(roomActions(votingRoom, true).vote).toBe(true);
  expect(roomView(guestVotedRoom)).toBe("waiting-reveal");
  expect(roomActions(guestVotedRoom, true).vote).toBe(false);
  expect(roomActions(guestVotedRoom, true).reveal).toBe(false);
  expect(roomActions(discussionRoom, true).finalize).toBe(true);
  const old = discussionRoom.round!;
  expect(commandResolution(guestVotedRoom, pendingGuestVote)).toBe("resolved");
  expect(
    commandResolution(guestVotedRoom, {
      command: { kind: "vote", taskId: old.taskId, roundId: old.id, points: 1 },
    }),
  ).toBe("superseded");
  expect(
    commandResolution(nextTaskRoom, {
      command: {
        kind: "finalize",
        taskId: old.taskId,
        roundId: old.id,
        points: 8,
      },
    }),
  ).toBe("resolved");
  expect(roomView(nextTaskRoom)).toBe("next-task");
  expect(nextTaskRoom.round).toBeNull();
  expect(nextTaskRoom.currentTask?.id).not.toBe(
    nextTaskRoom.lastCompletedRound?.taskId,
  );
});

it("ignores outdated snapshots and SignalR revisions", () => {
  expect(newerRoom(nextTaskRoom, discussionRoom)).toBe(nextTaskRoom);
  expect(nextRevision(7, 6, 7)).toBe(7);
  expect(nextRevision(9, 8, 7)).toBe(9);
  expect(nextRevision(7, 10, 7)).toBe(10);
});

it("separates Host and Participant snapshots and hides guest data after access loss", async () => {
  storeHost();
  sessionStorage.setItem(
    "planning-poker.guest.v1." + id,
    JSON.stringify({
      sessionId: id,
      participantId: guestId,
      participantToken: "guest-token",
      expiresAt: Date.now() + 60_000,
      inviteToken: "0123456789ABCDEF0123456789ABCDEF",
    }),
  );
  let deny = false;
  let offline = false;
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
    const bearer = new Headers(init?.headers).get("Authorization");
    if (String(url).endsWith("/auth/me")) {
      expect(bearer).toBe("Bearer host-token");
      return Response.json(hostProfile);
    }
    if (bearer === "Bearer host-token")
      return Response.json({ ...votingRoom, revision: 10 });
    expect(bearer).toBe("Bearer guest-token");
    if (offline) throw new TypeError("response lost");
    if (deny)
      return Response.json(
        { code: guestAccessDenied.code, message: guestAccessDenied.message },
        { status: guestAccessDenied.status },
      );
    return Response.json(guestVotedRoom);
  });
  vi.stubGlobal("fetch", fetch);
  expect(readGuest(id)?.participantId).toBe(guestId);
  const view = renderHook(
    () => ({ host: useRoom(id, "HOST"), guest: useRoom(id, "PARTICIPANT") }),
    { wrapper: provider() },
  );
  await waitFor(() => {
    expect(view.result.current.host.snapshot?.revision).toBe(10);
    expect(view.result.current.guest.snapshot?.round?.ownVote).toBe(0);
  });
  expect(view.result.current.host.key).not.toEqual(
    view.result.current.guest.key,
  );
  offline = true;
  await act(async () => {
    await expect(view.result.current.guest.refresh()).rejects.toMatchObject({
      kind: "network",
    });
  });
  expect(readGuest(id)?.participantId).toBe(guestId);
  expect(view.result.current.guest.snapshot?.sessionId).toBe(id);
  offline = false;
  deny = true;
  await act(async () => {
    await expect(view.result.current.guest.refresh()).rejects.toMatchObject({
      status: 404,
    });
  });
  await waitFor(() => expect(view.result.current.guest.denied).toBe(true));
  expect(view.result.current.guest.snapshot).toBeUndefined();
  expect(view.result.current.host.snapshot?.sessionId).toBe(id);
  expect(readGuest(id)).toBeUndefined();
});

it.each(["short", "link"])(
  "joins again via a valid %s invitation after guest rejection",
  async (kind) => {
    const sessionId = crypto.randomUUID();
    const otherSessionId = crypto.randomUUID();
    const inviteToken = crypto.randomUUID().replaceAll("-", "").toUpperCase();
    const invitation = kind === "short" ? "ABCDEF" : inviteToken;
    const joinIds = [crypto.randomUUID(), crypto.randomUUID()];
    sessionStorage.setItem(
      "planning-poker.guest.v1." + otherSessionId,
      JSON.stringify({
        sessionId: otherSessionId,
        participantId: guestId,
        participantToken: "another-guest",
        expiresAt: Date.now() + 60_000,
        inviteToken,
      }),
    );
    let joined = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>(async (url, init) => {
        if (String(url).endsWith("/join/preview")) {
          expect(JSON.parse(String(init?.body))).toEqual(
            kind === "short" ? { inviteCode: invitation } : { inviteToken },
          );
          return Response.json({
            sessionName: "Room",
            hostName: "Host",
            status: "IN_PROGRESS",
            inviteToken,
          });
        }
        if (String(url).endsWith("/join")) {
          return Response.json({
            sessionId,
            participantId: joinIds[joined++],
            expiresIn: 100,
            participantToken: `token-${joined}`,
          });
        }
        return Response.json(
          { code: "SESSION_NOT_FOUND", message: "Недоступно" },
          { status: 404 },
        );
      }),
    );
    await connectGuest(inviteToken, "Гость");
    const wrapper = provider();
    const room = renderHook(() => useRoom(sessionId, "PARTICIPANT"), {
      wrapper,
    });
    await waitFor(() => expect(room.result.current.denied).toBe(true));
    expect(readGuest(sessionId)).toBeUndefined();
    expect(guestToken(otherSessionId, guestId)).toBe("another-guest");
    room.unmount();
    const join = renderHook(useJoin, { wrapper });
    expect(join.result.current.existingRoom(invitation)).toBeUndefined();
    await act(async () => join.result.current.lookup(invitation));
    await waitFor(() =>
      expect(join.result.current.preview?.sessionName).toBe("Room"),
    );
    await act(async () => {
      await expect(join.result.current.join("Гость")).resolves.toBe(sessionId);
    });
    expect(readGuest(sessionId)?.participantId).toBe(joinIds[1]);
  },
);

it("discards a delayed older REST result and waits for a notified revision", async () => {
  storeHost();
  let incoming = nextTaskRoom;
  let release!: () => void;
  const delay = new Promise<void>((resolve) => {
    release = resolve;
  });
  let delayRead = false;
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>(async (url) => {
      if (String(url).endsWith("/auth/me")) return Response.json(hostProfile);
      const captured = incoming;
      if (delayRead) await delay;
      return Response.json(captured);
    }),
  );
  const { result } = renderHook(() => useRoom(id, "HOST"), {
    wrapper: provider(),
  });
  await waitFor(() => expect(result.current.snapshot?.revision).toBe(7));

  incoming = discussionRoom;
  delayRead = true;
  let read!: Promise<unknown>;
  act(() => {
    read = result.current.refresh();
  });
  await act(async () => {
    release();
    await read;
  });
  expect(result.current.snapshot?.revision).toBe(7);
  act(() => result.current.expectRevision(9));
  await waitFor(() => expect(result.current.fresh).toBe(false));
  incoming = { ...nextTaskRoom, revision: 9 };
  await act(async () => {
    await result.current.refresh();
  });
  await waitFor(() => expect(result.current.fresh).toBe(true));
  expect(result.current.snapshot?.revision).toBe(9);
});

it("repeats guest join with the same stable invitation, UUID and normalized name", async () => {
  const token = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  const room = "2eb90d64-6c47-4a58-a1e0-80e38fbefc4a";
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockRejectedValueOnce(new TypeError("response lost"))
    .mockResolvedValueOnce(
      Response.json({
        sessionId: room,
        participantId: guestId,
        expiresIn: 100,
        participantToken: "guest-proof",
      }),
    );
  vi.stubGlobal("fetch", fetch);
  await expect(connectGuest(token, " Гость ")).rejects.toMatchObject({
    code: "NETWORK_ERROR",
  });
  expect(readJoinAttempt(token)?.displayName).toBe("Гость");
  await expect(connectGuest(token, "Другое имя")).rejects.toMatchObject({
    code: "JOIN_RECOVERY_REQUIRED",
  });
  await expect(connectGuest(token, "Гость")).resolves.toBe(room);
  const bodies = fetch.mock.calls.map(([, options]) =>
    JSON.parse(String(options?.body)),
  );
  expect(bodies[0]).toEqual(bodies[1]);
  expect(bodies[0].joinAttemptId).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4/);
  expect(readJoinAttempt(token)).toBeUndefined();
  expect(guestToken(room, guestId)).toBe("guest-proof");
  expect(() => guestToken(id, guestId)).toThrow();
  await expect(connectGuest(token, "Гость")).resolves.toBe(room);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("can join B while keeping the uncertain attempt for A", async () => {
  const first = "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
  const second = "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC";
  const reply = (sessionId: string) =>
    Response.json({
      sessionId,
      participantId: guestId,
      participantToken: "guest",
      expiresIn: 100,
    });
  const roomA = crypto.randomUUID();
  const roomB = crypto.randomUUID();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockRejectedValueOnce(new TypeError("response lost"))
    .mockResolvedValueOnce(reply(roomB))
    .mockResolvedValueOnce(reply(roomA));
  vi.stubGlobal("fetch", fetch);
  await expect(connectGuest(first, "Гость А")).rejects.toMatchObject({
    kind: "network",
  });
  const saved = readJoinAttempt(first);
  await expect(connectGuest(second, "Гость Б")).resolves.toBe(roomB);
  expect(readJoinAttempt(first)).toEqual(saved);
  await expect(connectGuest(first, "Гость А")).resolves.toBe(roomA);
  expect(fetch.mock.calls[0]?.[1]?.body).toBe(fetch.mock.calls[2]?.[1]?.body);
});

it("loads and paginates a server-side session filter using the returned cursor", async () => {
  storeHost();
  const base = {
    id,
    name: "First",
    status: "IN_PROGRESS",
    totalTasks: 2,
    estimatedTasks: 1,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>(async (input, options) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/auth/me")) return Response.json(hostProfile);
      expect(new Headers(options?.headers).get("Authorization")).toBe(
        "Bearer host-token",
      );
      expect(url.searchParams.get("limit")).toBe("25");
      expect(url.searchParams.get("status")).toBe("active");
      return url.searchParams.has("cursor")
        ? Response.json({
            items: [{ ...base, id: guestId, name: "Second" }],
            nextCursor: null,
          })
        : Response.json({ items: [base], nextCursor: "123.cursor" });
    }),
  );
  const { result } = renderHook(() => useSessionList("active"), {
    wrapper: provider(),
  });
  await waitFor(() => expect(result.current.items).toHaveLength(1));
  expect(result.current.hasNextPage).toBe(true);
  await act(async () => {
    await result.current.loadMore();
  });
  await waitFor(() =>
    expect(result.current.items.map((row) => row.name)).toEqual([
      "First",
      "Second",
    ]),
  );
  expect(result.current.hasNextPage).toBe(false);
});

it("distinguishes missing history from a denied room and validates a 422 report", async () => {
  const report = {
    fileName: "bad.csv",
    acceptedRows: 0,
    rejectedRows: 1,
    totalRows: 1,
    errors: [
      {
        rowNumber: 2,
        field: "storyPoints",
        code: "INVALID_SP",
        message: "Unusable",
      },
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json(
          { code: "HISTORY_NOT_FOUND", message: "Absent" },
          { status: 404 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          { code: "SESSION_NOT_FOUND", message: "Denied" },
          { status: 404 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          { code: "HISTORY_NO_VALID_ROWS", message: "Rejected", report },
          { status: 422 },
        ),
      ),
  );
  const signal = new AbortController().signal;
  await expect(historyApi.read("host", id, signal)).resolves.toBeNull();
  await expect(historyApi.read("host", id, signal)).rejects.toMatchObject({
    code: "SESSION_NOT_FOUND",
  });
  const result = await historyApi
    .replace("host", id, new File(["csv"], "bad.csv"))
    .catch((failure: unknown) => failure);
  expect(rejectedHistoryReport(result)).toEqual(report);
});

it("keeps CSV export errors and validates the server filename with a safe fallback", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      Response.json(
        { code: "SESSION_NOT_COMPLETED", message: "Wait" },
        { status: 409 },
      ),
    )
    .mockResolvedValueOnce(
      new Response("id,title", {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition":
            "attachment; filename*=UTF-8''%D0%98%D1%82%D0%BE%D0%B3.csv",
        },
      }),
    );
  vi.stubGlobal("fetch", fetch);
  await expect(fetchExport("host-token", id)).rejects.toMatchObject({
    status: 409,
    code: "SESSION_NOT_COMPLETED",
  });
  await expect(fetchExport("host-token", id)).resolves.toMatchObject({
    name: "Итог.csv",
    file: expect.any(Blob),
  });
  expect(
    new Headers(fetch.mock.calls[0]?.[1]?.headers).get("Authorization"),
  ).toBe("Bearer host-token");
  expect(exportFileName("attachment; filename=../../malware.exe")).toBe(
    "planning-poker.csv",
  );
});

it("отличает пустую активную комнату от исчерпанной и восстанавливает запуск без CSV", () => {
  const queue = {
    state: "empty" as const,
    canImport: true,
    canStart: true,
    canAddTask: false,
    canReorder: false,
    canSkip: false,
    canComplete: false,
    canExport: false,
  };
  const lobby = { ...preparingRoom, queue };
  const pending = { command: { kind: "start" as const } };
  expect(roomActions(lobby, true).start).toBe(true);
  expect(commandResolution(lobby, pending)).toBe("retry");
  const empty = {
    ...lobby,
    status: "IN_PROGRESS" as const,
    queue: { ...queue, canImport: false, canStart: false, canAddTask: true },
  };
  expect(commandResolution(empty, pending)).toBe("resolved");
  expect(roomView(empty)).toBe("empty");
  expect(roomActions(empty, true).complete).toBe(false);
  const done = {
    ...empty,
    progress: { totalTasks: 1, estimatedTasks: 1 },
    queue: { ...empty.queue, state: "exhausted" as const, canComplete: true },
  };
  expect(roomView(done)).toBe("all-estimated");
  expect(roomActions(done, true).complete).toBe(true);
  expect(roomActions(done, false).complete).toBe(false);
  expect(roomActions({ ...done, role: "PARTICIPANT" }, true).complete).toBe(
    false,
  );
});
