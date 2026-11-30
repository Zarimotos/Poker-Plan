import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hostProfile, sessionFixtures } from "../fixtures/host";
import {
  csvMapping,
  csvPreview,
  csvUpload,
  currentTask,
  demoCsv,
  emptyQueue,
  partialQueue,
  tasks,
} from "../fixtures/workflow";
import { createQueryClient } from "../src/app/query-client";
import { AuthProvider } from "../src/hooks/auth/AuthProvider";
import { writeHostCredentials } from "../src/hooks/auth/host-session-storage";
import { useCsvImport } from "../src/hooks/import/useCsvImport";
import { useSession } from "../src/hooks/sessions/useSession";
import { useTaskQueue } from "../src/hooks/sessions/useTaskQueue";
import { useVoting } from "../src/hooks/sessions/useVoting";

const session = sessionFixtures.CREATED;
const file = new File([demoCsv], "tasks.csv", { type: "text/csv" });

function wrapper() {
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false } });
  return function Wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={queryClient}>
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    );
  };
}

beforeEach(() => {
  sessionStorage.clear();
  writeHostCredentials({
    accessToken: "test-workflow-token",
    expiresAt: Date.now() + 60_000,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("сбрасывает проверку при смене назначения, повторно подтверждает тот же previewId и получает серверную очередь", async () => {
  let confirms = 0;
  let imported = false;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, options) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/auth/me")) return Response.json(hostProfile);
    if (path.endsWith("/tasks"))
      return Response.json(imported ? partialQueue : emptyQueue);
    if (path.endsWith("/csv/preview"))
      return Response.json(options?.method === "PUT" ? csvPreview : csvUpload);
    if (path.endsWith("/csv/import")) {
      if (++confirms === 1)
        return Response.json(
          { code: "CSV_TIMEOUT", message: "Повторите" },
          { status: 504 },
        );
      imported = true;
      return Response.json({ importedCount: 2, alreadyImported: true });
    }
    return Response.json(imported ? sessionFixtures.TASKS_IMPORTED : session);
  });
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(
    () => ({ csv: useCsvImport(session.id), queue: useTaskQueue(session.id) }),
    { wrapper: wrapper() },
  );
  await waitFor(() => expect(result.current.csv.canEdit).toBe(true));
  await act(async () => {
    await result.current.csv.upload(file);
  });
  expect(result.current.csv.file?.columns[0]?.name).toBe(
    result.current.csv.file?.columns[1]?.name,
  );
  act(() => result.current.csv.setMapping(csvMapping));
  await act(async () => {
    await result.current.csv.validate();
  });
  expect(result.current.csv.preview?.invalidRows).toBe(1);
  act(() => result.current.csv.setMapping(csvMapping.slice(0, 3)));
  expect(result.current.csv.preview).toBeNull();
  expect(result.current.csv.canConfirm).toBe(false);
  await act(async () => {
    await expect(result.current.csv.confirm()).rejects.toMatchObject({
      code: "NO_VALID_TASKS",
    });
  });
  expect(confirms).toBe(0);
  await act(async () => {
    await result.current.csv.validate();
  });
  expect(result.current.queue.data?.totalTasks).toBe(0);
  await act(async () => {
    await expect(result.current.csv.confirm()).rejects.toMatchObject({
      status: 504,
    });
  });
  await waitFor(() => expect(result.current.csv.canConfirm).toBe(true));
  expect(result.current.csv.confirmationUncertain).toBe(true);
  expect(result.current.csv.canEdit).toBe(false);
  await act(async () => {
    await expect(result.current.csv.confirm()).resolves.toMatchObject({
      importedCount: 2,
    });
  });
  await waitFor(() => expect(result.current.queue.data?.totalTasks).toBe(2));
  expect(result.current.csv.preview).toBeNull();
  const bodies = fetch.mock.calls
    .filter(([url]) => String(url).endsWith("/csv/import"))
    .map(([, options]) => options?.body);
  expect(bodies).toEqual(
    Array(2).fill(JSON.stringify({ previewId: csvUpload.previewId })),
  );
});

it("отменяет незавершённое чтение CSV при смене сессии и не показывает его поздний результат", async () => {
  const nextId = "918910d3-affa-43b5-b1cc-5a2ef5f5630d";
  let late: ((response: Response) => void) | undefined;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/auth/me")) return Response.json(hostProfile);
    if (path.endsWith("/csv/preview"))
      return new Promise<Response>((resolve) => {
        late = resolve;
      });
    return Response.json({
      ...session,
      id: path.endsWith(nextId) ? nextId : session.id,
    });
  });
  vi.stubGlobal("fetch", fetch);
  const { result, rerender } = renderHook(({ id }) => useCsvImport(id), {
    wrapper: wrapper(),
    initialProps: { id: session.id },
  });
  await waitFor(() => expect(result.current.canEdit).toBe(true));
  let settled: Promise<unknown> | undefined;
  act(() => {
    settled = result.current.upload(file).catch((error: unknown) => error);
  });
  await waitFor(() => expect(late).toBeTypeOf("function"));
  rerender({ id: nextId });
  await act(async () => {
    late?.(Response.json(csvUpload));
    await expect(settled).resolves.toMatchObject({ name: "AbortError" });
  });
  await waitFor(() => expect(result.current.canEdit).toBe(true));
  expect(result.current.file).toBeNull();
  expect(result.current.stage).toBe("select");
});

it("превращает NO_PENDING_TASKS в состояние итогов и блокирует команду по недоступному снимку", async () => {
  let denied = false;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/auth/me")) return Response.json(hostProfile);
    if (path.endsWith("/tasks/current"))
      return Response.json(
        { code: "NO_PENDING_TASKS", message: "Нет задач" },
        { status: 404 },
      );
    if (denied)
      return Response.json(
        { code: "OWNER_REQUIRED", message: "Доступ запрещён" },
        { status: 403 },
      );
    return Response.json(sessionFixtures.IN_PROGRESS);
  });
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(
    () => ({
      session: useSession(session.id),
      voting: useVoting(session.id),
    }),
    { wrapper: wrapper() },
  );
  await waitFor(() => expect(result.current.voting.hasFinished).toBe(true));
  expect(result.current.voting.error).toBeNull();
  denied = true;
  await act(async () => {
    await expect(result.current.session.refresh()).rejects.toMatchObject({
      status: 403,
    });
  });
  await waitFor(() => expect(result.current.voting.current).toBeUndefined());
  await act(async () => {
    await expect(
      result.current.voting.confirmEstimate({
        taskId: tasks[0].id,
        storyPoints: 0,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
  expect(
    fetch.mock.calls.some(([, options]) => options?.method === "POST"),
  ).toBe(false);
});

it("после неопределённого подтверждения позволяет повторить только исходный SP", async () => {
  const confirmed = { ...tasks[1], finalStoryPoints: 0, status: "ESTIMATED" };
  let submitted = 0;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, options) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/auth/me")) return Response.json(hostProfile);
    if (path.endsWith("/tasks/current")) return Response.json(currentTask);
    if (options?.method === "POST") {
      if (++submitted === 1)
        return Response.json(
          { code: "HTTP_503", message: "Неизвестный результат" },
          { status: 503 },
        );
      return Response.json({
        task: confirmed,
        nextTaskId: null,
        hasNextTask: false,
      });
    }
    return Response.json(sessionFixtures.IN_PROGRESS);
  });
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useVoting(session.id), {
    wrapper: wrapper(),
  });
  await waitFor(() => expect(result.current.canEstimate).toBe(true));

  const taskId = tasks[1].id;
  await act(async () => {
    await expect(
      result.current.confirmEstimate({ taskId, storyPoints: 0 }),
    ).rejects.toMatchObject({ status: 503 });
  });
  await waitFor(() =>
    expect(result.current).toMatchObject({
      canEstimate: true,
      retryStoryPoints: 0,
    }),
  );
  await act(async () => {
    await expect(
      result.current.confirmEstimate({ taskId, storyPoints: 0.5 }),
    ).rejects.toMatchObject({ code: "ESTIMATE_RETRY_REQUIRED" });
  });
  await act(async () => {
    await expect(
      result.current.confirmEstimate({ taskId, storyPoints: 0 }),
    ).resolves.toMatchObject({
      hasNextTask: false,
      task: { finalStoryPoints: 0 },
    });
  });
  const writes = fetch.mock.calls.filter(
    ([, options]) => options?.method === "POST",
  );
  expect(writes.map(([, options]) => options?.body)).toEqual(
    Array(2).fill('{"storyPoints":0}'),
  );
});
