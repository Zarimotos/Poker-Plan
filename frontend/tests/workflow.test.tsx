import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hostProfile, sessionFixtures } from "../fixtures/host";
import { interruptedCsvMapping } from "../fixtures/recovery";
import {
  csvMapping,
  csvPreview,
  csvRemappedPreview,
  csvUpload,
  completedSummary,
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
import { useSessionSummary } from "../src/hooks/sessions/useSessionSummary";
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

function missingDraft() {
  return Response.json(
    { code: "CSV_DRAFT_NOT_FOUND", message: "Черновик отсутствует" },
    { status: 404 },
  );
}

function serverDraft(preview: typeof csvPreview | null, mapping = csvMapping) {
  return Response.json({
    ...csvUpload,
    fileName: "tasks.csv",
    delimiter: ",",
    previewId: preview?.previewId ?? csvUpload.previewId,
    mapping: preview ? mapping : null,
    preview,
  });
}

function stalePreview() {
  return Response.json(
    {
      code: "STALE_PREVIEW",
      message: "Предпросмотр отсутствует или заменён. Загрузите файл заново.",
    },
    { status: 409 },
  );
}

it("заменяет previewId при каждой разметке и подтверждает последнюю версию повторно без дублей", async () => {
  let confirms = 0;
  let imported = false;
  let currentId = csvUpload.previewId;
  const previews = [csvPreview, csvRemappedPreview];
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, options) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/auth/me")) return Response.json(hostProfile);
    if (path.endsWith("/tasks"))
      return Response.json(imported ? partialQueue : emptyQueue);
    if (path.endsWith("/csv/preview")) {
      if (options?.method === "GET") return missingDraft();
      if (options?.method !== "PUT") return Response.json(csvUpload);
      if (JSON.parse(String(options.body)).previewId !== currentId)
        return stalePreview();
      const preview = previews.shift();
      if (!preview) throw new Error("Unexpected mapping request");
      currentId = preview.previewId;
      return Response.json(preview);
    }
    if (path.endsWith("/csv/import")) {
      if (JSON.parse(String(options?.body)).previewId !== currentId)
        return stalePreview();
      if (++confirms === 1) {
        imported = true;
        return Response.json(
          { code: "CSV_TIMEOUT", message: "Повторите" },
          { status: 504 },
        );
      }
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
  await waitFor(() => expect(result.current.csv.file).toEqual(csvUpload));
  expect(result.current.csv.file?.columns[0]?.name).toBe(
    result.current.csv.file?.columns[1]?.name,
  );
  expect(result.current.csv.file?.columns[5]?.name).toBe(" Теги ");
  act(() => result.current.csv.setMapping(csvMapping));
  await act(async () => {
    await result.current.csv.validate();
  });
  await waitFor(() => expect(result.current.csv.preview?.invalidRows).toBe(1));
  expect(result.current.csv.file?.previewId).toBe(csvPreview.previewId);
  act(() => result.current.csv.setMapping(csvMapping.slice(0, 3)));
  await waitFor(() => expect(result.current.csv.preview).toBeNull());
  expect(result.current.csv.file?.previewId).toBe(csvPreview.previewId);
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
  await waitFor(() =>
    expect(result.current.csv.preview?.previewId).toBe(
      csvRemappedPreview.previewId,
    ),
  );
  expect(result.current.queue.data?.totalTasks).toBe(0);
  await act(async () => {
    await expect(result.current.csv.confirm()).rejects.toMatchObject({
      status: 504,
    });
  });
  await waitFor(() => expect(result.current.csv.canConfirm).toBe(false));
  expect(result.current.csv.confirmationUncertain).toBe(false);
  expect(result.current.csv.canEdit).toBe(false);
  await waitFor(() => expect(result.current.queue.data?.totalTasks).toBe(2));
  await waitFor(() => expect(result.current.csv.preview).toBeNull());
  const bodies = fetch.mock.calls
    .filter(([url]) => String(url).endsWith("/csv/import"))
    .map(([, options]) => options?.body);
  expect(bodies).toEqual([
    JSON.stringify({ previewId: csvRemappedPreview.previewId }),
  ]);
  const mappingIds = fetch.mock.calls
    .filter(([, options]) => options?.method === "PUT")
    .map(([, options]) => JSON.parse(String(options?.body)).previewId);
  expect(mappingIds).toEqual([csvUpload.previewId, csvPreview.previewId]);
});

async function mappedDraft() {
  const view = renderHook(
    () => ({ csv: useCsvImport(session.id), session: useSession(session.id) }),
    { wrapper: wrapper() },
  );
  const { result } = view;
  await waitFor(() => expect(result.current.csv.canEdit).toBe(true));
  await act(async () => {
    await result.current.csv.upload(file);
  });
  act(() => result.current.csv.setMapping(csvMapping));
  await act(async () => {
    await result.current.csv.validate();
  });
  await waitFor(() =>
    expect(result.current.csv.preview?.previewId).toBe(csvPreview.previewId),
  );
  return view;
}

it("отменяет разметку по последнему ID, даже если локальные изменения скрыли предпросмотр", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, options) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/auth/me")) return Response.json(hostProfile);
    if (path.endsWith("/csv/preview")) {
      if (options?.method === "GET") return missingDraft();
      return Response.json(options?.method === "PUT" ? csvPreview : csvUpload);
    }
    if (options?.method === "DELETE") {
      return path.endsWith("/" + csvPreview.previewId)
        ? new Response(null, { status: 204 })
        : stalePreview();
    }
    return Response.json(session);
  });
  vi.stubGlobal("fetch", fetch);
  const { result } = await mappedDraft();
  act(() => result.current.csv.setMapping(csvMapping.slice(0, 3)));
  await waitFor(() => expect(result.current.csv.preview).toBeNull());
  await act(async () => {
    await result.current.csv.cancel();
  });
  await waitFor(() =>
    expect(result.current.csv).toMatchObject({
      stage: "select",
      file: null,
      error: null,
    }),
  );
  expect(
    fetch.mock.calls.filter(([, options]) => options?.method === "DELETE"),
  ).toHaveLength(1);
});

it.each(["validate", "confirm", "cancel"] as const)(
  "сверяет серверный черновик после 409 на %s",
  async (operation) => {
    let changedElsewhere = false;
    let conflicts = 0;
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, options) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/auth/me")) return Response.json(hostProfile);
      if (options?.method === "GET" && path.endsWith("/csv/preview")) {
        return changedElsewhere
          ? serverDraft(csvRemappedPreview)
          : missingDraft();
      }
      if (options?.method === "POST" && path.endsWith("/csv/preview")) {
        return Response.json(
          changedElsewhere
            ? { ...csvUpload, previewId: csvRemappedPreview.previewId }
            : csvUpload,
        );
      }
      if (path.includes("/csv/")) {
        if (!changedElsewhere) return Response.json(csvPreview);
        conflicts++;
        return stalePreview();
      }
      return Response.json(
        changedElsewhere && operation === "confirm"
          ? sessionFixtures.TASKS_IMPORTED
          : session,
      );
    });
    vi.stubGlobal("fetch", fetch);
    const { result } = await mappedDraft();
    changedElsewhere = true;
    await act(async () => {
      await expect(result.current.csv[operation]()).rejects.toMatchObject({
        status: 409,
        code: "STALE_PREVIEW",
      });
    });
    await waitFor(() =>
      expect(result.current.csv).toMatchObject({
        stage: operation === "confirm" ? "select" : "preview",
        preview: operation === "confirm" ? null : csvRemappedPreview,
        canConfirm: operation !== "confirm",
        confirmationUncertain: false,
        error: { status: 409, code: "STALE_PREVIEW" },
      }),
    );
    expect(conflicts).toBe(1);
    if (operation === "confirm") {
      await waitFor(() =>
        expect(result.current.session.data?.status).toBe("TASKS_IMPORTED"),
      );
      expect(result.current.csv.canEdit).toBe(false);
    } else {
      await waitFor(() => expect(result.current.csv.canEdit).toBe(true));
      expect(result.current.csv.file?.previewId).toBe(
        csvRemappedPreview.previewId,
      );
    }
  },
);

it("завершает загрузку в фоне и сохраняет ответ только для исходной сессии", async () => {
  const nextId = "918910d3-affa-43b5-b1cc-5a2ef5f5630d";
  let late: ((response: Response) => void) | undefined;
  let uploaded = false;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, options) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/auth/me")) return Response.json(hostProfile);
    if (path.endsWith("/csv/preview")) {
      if (options?.method === "GET")
        return uploaded && path.includes(session.id)
          ? serverDraft(null)
          : missingDraft();
      return new Promise<Response>((resolve) => {
        late = (result) => {
          uploaded = true;
          resolve(result);
        };
      });
    }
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
    settled = result.current.upload(file);
  });
  await waitFor(() => expect(late).toBeTypeOf("function"));
  rerender({ id: nextId });
  await act(async () => {
    late?.(Response.json(csvUpload));
    await expect(settled).resolves.toEqual(csvUpload);
  });
  await waitFor(() => expect(result.current.canEdit).toBe(true));
  expect(result.current.file).toBeNull();
  expect(result.current.stage).toBe("select");
  rerender({ id: session.id });
  await waitFor(() => expect(result.current.file).toMatchObject(csvUpload));
});

it("восстанавливает проверенный предпросмотр с сервера при размонтировании и reload", async () => {
  let validated = false;
  const mappingIds: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>(async (input, options) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/auth/me")) return Response.json(hostProfile);
      if (path.endsWith("/csv/preview")) {
        if (options?.method === "PUT") {
          mappingIds.push(JSON.parse(String(options.body)).previewId);
          validated = true;
          return Response.json(csvPreview);
        }
        if (options?.method === "GET")
          return validated ? serverDraft(csvPreview) : missingDraft();
        return Response.json(csvUpload);
      }
      return Response.json(session);
    }),
  );
  const mounted = wrapper();
  const original = renderHook(() => useCsvImport(session.id), {
    wrapper: mounted,
  });
  await waitFor(() => expect(original.result.current.canEdit).toBe(true));
  await act(async () => {
    await original.result.current.upload(file);
  });
  act(() => original.result.current.setMapping(csvMapping));
  await act(async () => {
    await original.result.current.validate();
  });
  await waitFor(() =>
    expect(original.result.current.preview?.previewId).toBe(
      csvPreview.previewId,
    ),
  );
  const preview = original.result.current.preview;
  expect(preview?.tasks).toHaveLength(csvPreview.tasks.length);
  expect(original.result.current.shouldWarnBeforeUnload).toBe(true);
  const key = `planning-poker.csv-recovery.v1:${hostProfile.id}:${session.id}`;
  expect(JSON.parse(sessionStorage.getItem(key) ?? "{}")).toEqual({
    kind: "revalidate",
    file: { ...csvUpload, previewId: csvPreview.previewId },
    mapping: csvMapping,
  });
  original.unmount();

  const reopened = renderHook(() => useCsvImport(session.id), {
    wrapper: mounted,
  });
  await waitFor(() => expect(reopened.result.current.preview).toEqual(preview));
  reopened.unmount();

  const reload = renderHook(() => useCsvImport(session.id), {
    wrapper: wrapper(),
  });
  await waitFor(() => expect(reload.result.current.canConfirm).toBe(true));
  expect(reload.result.current).toMatchObject({
    mapping: csvMapping,
    preview: csvPreview,
    stage: "preview",
    recovery: null,
    canConfirm: true,
  });
  expect(mappingIds).toEqual([csvUpload.previewId]);
});

it.each(["request lost", "response lost", "newer server mapping"] as const)(
  "restores CSV mapping on reload with %s",
  async (outcome) => {
    const accepted = outcome !== "request lost";
    const localMapping = interruptedCsvMapping.local.mapping;
    const serverMapping: typeof localMapping =
      outcome === "newer server mapping"
        ? localMapping.map((entry) => ({
            ...entry,
            role:
              entry.role === "TITLE"
                ? "TASK_ID"
                : entry.role === "TASK_ID"
                  ? "TITLE"
                  : entry.role,
          }))
        : localMapping;
    let release!: () => void;
    const pending = new Promise<Response>((resolve) => {
      release = () => resolve(Response.json(csvPreview));
    });
    let submitted = false;
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, options) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/auth/me")) return Response.json(hostProfile);
      if (path.endsWith("/csv/preview")) {
        if (options?.method === "PUT") {
          submitted = true;
          return pending;
        }
        return serverDraft(
          submitted && accepted ? csvPreview : null,
          serverMapping,
        );
      }
      return Response.json(session);
    });
    vi.stubGlobal("fetch", fetch);
    const original = renderHook(() => useCsvImport(session.id), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(original.result.current.canEdit).toBe(true));
    act(() => original.result.current.setMapping(localMapping));
    let validation!: Promise<unknown>;
    act(() => {
      validation = original.result.current.validate().catch(() => {});
    });
    await waitFor(() => expect(submitted).toBe(true));
    original.unmount();
    const reload = renderHook(() => useCsvImport(session.id), {
      wrapper: wrapper(),
    });
    await waitFor(() =>
      expect(reload.result.current.mapping).toEqual(serverMapping),
    );
    expect(reload.result.current.file?.previewId).toBe(
      accepted ? csvPreview.previewId : csvUpload.previewId,
    );
    expect(reload.result.current.preview).toEqual(accepted ? csvPreview : null);
    expect(reload.result.current.canConfirm).toBe(accepted);
    expect(
      fetch.mock.calls.filter(([, options]) => options?.method === "PUT"),
    ).toHaveLength(1);
    await act(async () => {
      release();
      await validation;
    });
  },
);

it("после reload повторяет неопределённое подтверждение с прежним ID только для исходного аккаунта", async () => {
  let host = hostProfile;
  let validated = false;
  const requests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>(async (input, options) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/auth/me")) return Response.json(host);
      if (path.endsWith("/csv/preview")) {
        if (options?.method === "GET")
          return validated && host.id === hostProfile.id
            ? serverDraft(csvPreview)
            : missingDraft();
        if (options?.method === "PUT") validated = true;
        return Response.json(
          options?.method === "PUT" ? csvPreview : csvUpload,
        );
      }
      if (path.endsWith("/csv/import")) {
        requests.push(JSON.parse(String(options?.body)).previewId);
        return requests.length === 1
          ? new Response(null, { status: 504 })
          : Response.json({ importedCount: 2, alreadyImported: true });
      }
      return Response.json({ ...session, ownerId: host.id });
    }),
  );
  const original = await mappedDraft();
  await act(async () => {
    await expect(original.result.current.csv.confirm()).rejects.toMatchObject({
      status: 504,
    });
  });
  original.unmount();

  host = { ...hostProfile, id: "918910d3-affa-43b5-b1cc-5a2ef5f5630d" };
  const otherHost = renderHook(() => useCsvImport(session.id), {
    wrapper: wrapper(),
  });
  await waitFor(() => expect(otherHost.result.current.canEdit).toBe(true));
  expect(otherHost.result.current.hasDraft).toBe(false);
  expect(otherHost.result.current.canConfirm).toBe(false);
  otherHost.unmount();

  host = hostProfile;
  const sameHost = renderHook(() => useCsvImport(session.id), {
    wrapper: wrapper(),
  });
  await waitFor(() => expect(sameHost.result.current.canConfirm).toBe(true));
  expect(sameHost.result.current).toMatchObject({
    recovery: null,
    preview: csvPreview,
    canEdit: true,
  });
  await act(async () => {
    await expect(sameHost.result.current.confirm()).resolves.toMatchObject({
      alreadyImported: true,
    });
  });
  await waitFor(() => expect(sameHost.result.current.hasDraft).toBe(false));
  expect(requests).toEqual([csvPreview.previewId, csvPreview.previewId]);
  expect(
    sessionStorage.getItem(
      `planning-poker.csv-recovery.v1:${hostProfile.id}:${session.id}`,
    ),
  ).toBeNull();
});

it("после неопределённой разметки восстанавливает серверный черновик без подтверждения", async () => {
  let uploaded = false;
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>(async (input, options) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/auth/me")) return Response.json(hostProfile);
      if (path.endsWith("/csv/preview")) {
        if (options?.method === "GET")
          return uploaded ? serverDraft(null) : missingDraft();
        if (options?.method === "PUT")
          return Response.json(
            { code: "CSV_TIMEOUT", message: "Таймаут" },
            { status: 504 },
          );
        uploaded = true;
        return Response.json(csvUpload);
      }
      return Response.json(session);
    }),
  );
  const original = renderHook(() => useCsvImport(session.id), {
    wrapper: wrapper(),
  });
  await waitFor(() => expect(original.result.current.canEdit).toBe(true));
  await act(async () => {
    await original.result.current.upload(file);
  });
  act(() => original.result.current.setMapping(csvMapping));
  await act(async () => {
    await expect(original.result.current.validate()).rejects.toMatchObject({
      code: "CSV_TIMEOUT",
    });
  });
  original.unmount();
  const reload = renderHook(() => useCsvImport(session.id), {
    wrapper: wrapper(),
  });
  await waitFor(() => expect(reload.result.current.canEdit).toBe(true));
  expect(reload.result.current).toMatchObject({
    stage: "mapping",
    recovery: null,
    preview: null,
    canConfirm: false,
  });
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

it("после неопределённого подтверждения и обновления позволяет повторить только исходный SP", async () => {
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
  const initial = renderHook(() => useVoting(session.id), {
    wrapper: wrapper(),
  });
  const result = initial.result;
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
  initial.unmount();
  const reloaded = renderHook(() => useVoting(session.id), {
    wrapper: wrapper(),
  }).result;
  await waitFor(() =>
    expect(reloaded.current).toMatchObject({
      canEstimate: true,
      selectedStoryPoints: 0,
      retryStoryPoints: 0,
    }),
  );
  expect(submitted).toBe(1);
  await act(async () => {
    await expect(
      reloaded.current.confirmEstimate({ taskId, storyPoints: 0.5 }),
    ).rejects.toMatchObject({ code: "ESTIMATE_RETRY_REQUIRED" });
  });
  await act(async () => {
    await expect(
      reloaded.current.confirmEstimate({ taskId, storyPoints: 0 }),
    ).resolves.toMatchObject({
      hasNextTask: false,
      task: { finalStoryPoints: 0 },
    });
  });
  expect(reloaded.current.selectedStoryPoints).toBeNull();
  const writes = fetch.mock.calls.filter(
    ([, options]) => options?.method === "POST",
  );
  expect(writes.map(([, options]) => options?.body)).toEqual(
    Array(2).fill('{"storyPoints":0}'),
  );
});

it("восстанавливает выбранный ноль без отправки, изолирует аккаунт и сбрасывает черновик при смене задачи", async () => {
  let current = currentTask;
  let profile = hostProfile;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/auth/me")) return Response.json(profile);
    if (path.endsWith("/tasks/current")) return Response.json(current);
    return Response.json(sessionFixtures.IN_PROGRESS);
  });
  vi.stubGlobal("fetch", fetch);
  const mount = () =>
    renderHook(() => useVoting(session.id), { wrapper: wrapper() });
  const first = mount();
  await waitFor(() => expect(first.result.current.canEstimate).toBe(true));
  act(() => first.result.current.selectStoryPoints(0));
  expect(first.result.current.selectedStoryPoints).toBe(0);
  first.unmount();

  profile = { ...hostProfile, id: "bb4d68e2-c797-4783-9c1a-6c912d388480" };
  const other = mount();
  await waitFor(() => expect(other.result.current.canEstimate).toBe(true));
  expect(other.result.current.selectedStoryPoints).toBeNull();
  other.unmount();

  profile = hostProfile;
  const restored = mount();
  await waitFor(() =>
    expect(restored.result.current.selectedStoryPoints).toBe(0),
  );
  expect(restored.result.current.retryStoryPoints).toBeUndefined();
  expect(
    fetch.mock.calls.some(([, options]) => options?.method === "POST"),
  ).toBe(false);
  current = {
    ...currentTask,
    task: { ...tasks[0], finalStoryPoints: null, status: "ESTIMATING" },
  };
  await act(async () => {
    await restored.result.current.refresh();
  });
  await waitFor(() => {
    expect(restored.result.current.current).toMatchObject({
      task: { id: tasks[0].id },
    });
    expect(restored.result.current.selectedStoryPoints).toBeNull();
    expect(
      Object.keys(sessionStorage).filter((name) =>
        name.startsWith("planning-poker.host-estimate"),
      ),
    ).toHaveLength(0);
  });
});

it.each([
  { action: "start", deniedStatus: 403, restoreAccess: false },
  { action: "complete", deniedStatus: 404, restoreAccess: true },
] as const)(
  "отбрасывает поздний успех $action после отказа $deniedStatus",
  async ({ action, deniedStatus, restoreAccess }) => {
    const initialStatus = action === "start" ? "TASKS_IMPORTED" : "IN_PROGRESS";
    const lateStatus = action === "start" ? "IN_PROGRESS" : "COMPLETED";
    let denied = false;
    let settle: ((response: Response) => void) | undefined;
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, options) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/auth/me")) return Response.json(hostProfile);
      if (path.endsWith("/summary"))
        return Response.json({ ...completedSummary, status: initialStatus });
      if (options?.method === "POST")
        return new Promise<Response>((resolve) => {
          settle = resolve;
        });
      if (denied) {
        return Response.json(
          {
            code: deniedStatus === 403 ? "OWNER_REQUIRED" : "SESSION_NOT_FOUND",
            message: "Недоступно",
          },
          { status: deniedStatus },
        );
      }
      return Response.json(sessionFixtures[initialStatus]);
    });
    vi.stubGlobal("fetch", fetch);
    const { result } = renderHook(
      () => ({
        session: useSession(session.id),
        voting: useVoting(session.id),
        summary: useSessionSummary(session.id),
      }),
      { wrapper: wrapper() },
    );
    await waitFor(() =>
      expect(
        action === "start"
          ? result.current.voting.canStart
          : result.current.summary.canComplete,
      ).toBe(true),
    );
    let outcome: Promise<unknown> | undefined;
    act(() => {
      const pending =
        action === "start"
          ? result.current.voting.start()
          : result.current.summary.complete();
      outcome = pending.catch((error: unknown) => error);
    });
    await waitFor(() => expect(settle).toBeTypeOf("function"));

    denied = true;
    await act(async () => {
      await expect(result.current.session.refresh()).rejects.toMatchObject({
        status: deniedStatus,
      });
    });
    await waitFor(() => expect(result.current.session.data).toBeUndefined());

    if (restoreAccess) {
      denied = false;
      await act(async () => {
        await result.current.session.refresh();
      });
      await waitFor(() =>
        expect(result.current.session.data?.status).toBe(initialStatus),
      );
    }

    await act(async () => {
      settle?.(Response.json(sessionFixtures[lateStatus]));
      await expect(outcome).resolves.toMatchObject({
        code: "SESSION_ACCESS_CHANGED",
      });
    });
    expect(result.current.session.data?.status).toBe(
      restoreAccess ? initialStatus : undefined,
    );
  },
);
