import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { StrictMode } from "react";
import type { PropsWithChildren } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hostProfile, sessionFixtures } from "../fixtures/host";
import { preparingRoom } from "../fixtures/room";
import { csvUpload, emptyQueue, partialSummary } from "../fixtures/workflow";
import { defaultTimeoutMs } from "../src/api/client/http";
import { createQueryClient } from "../src/app/query-client";
import { authPath, paths, safeHostReturnTo } from "../src/app/paths";
import { routes } from "../src/app/router";
import { AuthProvider } from "../src/hooks/auth/AuthProvider";
import {
  readHostCredentials,
  writeHostCredentials,
} from "../src/hooks/auth/host-session-storage";
import { useAuth } from "../src/hooks/auth/useAuth";
import { useCreateSession } from "../src/hooks/sessions/useCreateSession";
import {
  useLastSession,
  useRememberSession,
} from "../src/hooks/sessions/useLastSession";
import { useSession } from "../src/hooks/sessions/useSession";

vi.mock("../src/realtime/session-connection", () => ({
  connectSession: vi.fn(() => () => {}),
}));

const savedSession = sessionFixtures.CREATED;
const sessionPath = paths.session(savedSession.id);

function providers() {
  const queryClient = createQueryClient();

  function Wrapper({ children }: PropsWithChildren) {
    return (
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>{children}</AuthProvider>
        </QueryClientProvider>
      </StrictMode>
    );
  }

  return { Wrapper, queryClient };
}

function storedHost() {
  writeHostCredentials({
    accessToken: "stored-test-token",
    expiresAt: Date.now() + 60_000,
  });
}

it.each([
  {
    label: "Файл CSV",
    endpoint: "/csv/preview",
    method: "POST",
    response: csvUpload,
    result: "Назначение колонок",
  },
  {
    label: "Исторический CSV",
    endpoint: "/history",
    method: "PUT",
    response: {
      fileName: "upload.csv",
      totalRows: 1,
      acceptedRows: 1,
      rejectedRows: 0,
      errors: [],
    },
    result: /upload\.csv · строк 1 · принято 1/,
  },
])(
  "загружает перетащенный файл через поле «$label»",
  async ({ label, endpoint, method, response, result }) => {
    storedHost();
    const uploaded = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>(async (input, options) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/auth/me")) return Response.json(hostProfile);
        if (path.endsWith(sessionPath + "/state"))
          return Response.json(preparingRoom);
        if (path.endsWith(sessionPath)) return Response.json(savedSession);
        if (path.endsWith(endpoint) && options?.method === method) {
          uploaded((options.body as FormData).get("file"));
          return Response.json(response);
        }
        return Response.json(
          {
            code: path.endsWith("/history")
              ? "HISTORY_NOT_FOUND"
              : "CSV_DRAFT_NOT_FOUND",
            message: "Файл отсутствует",
          },
          { status: 404 },
        );
      }),
    );
    const router = createMemoryRouter(routes, {
      initialEntries: [sessionPath],
    });
    const { Wrapper } = providers();
    render(
      <Wrapper>
        <RouterProvider router={router} />
      </Wrapper>,
    );

    const input = await screen.findByLabelText<HTMLInputElement>(
      new RegExp(`^${label}`),
    );
    await waitFor(() => expect(input.disabled).toBe(false));
    const target = screen.getByText(label);
    const file = new File(["id,title,storyPoints\nA,Example,1"], "upload.csv", {
      type: "text/csv",
    });
    const drag = { types: ["Files"], files: [], dropEffect: "none" };
    expect(fireEvent.dragOver(target, { dataTransfer: drag })).toBe(false);
    expect(drag.dropEffect).toBe("copy");
    fireEvent.drop(target, { dataTransfer: { files: [file, file] } });
    expect(screen.getByText("Загрузите один CSV-файл за раз.")).toBeTruthy();
    expect(uploaded).not.toHaveBeenCalled();

    expect(fireEvent.drop(target, { dataTransfer: { files: [file] } })).toBe(
      false,
    );

    await screen.findByText(result);
    expect(uploaded).toHaveBeenCalledExactlyOnceWith(file);
    expect(screen.queryByText("Загрузите один CSV-файл за раз.")).toBeNull();
    await waitFor(() => expect(input.disabled).toBe(false));
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(uploaded).toHaveBeenNthCalledWith(2, file));
    router.dispose();
  },
);

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("возвращает ведущего к исходной сессии после входа", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, options) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/auth/login")) {
      return Response.json({
        tokenType: "Bearer",
        expiresIn: 3600,
        accessToken: "test-token",
        refreshToken: "issued-refresh",
      });
    }
    if (path.endsWith("/auth/me")) return Response.json(hostProfile);
    if (
      path.endsWith(sessionPath + "/state") &&
      new Headers(options?.headers).get("Authorization") === "Bearer test-token"
    ) {
      return Response.json(preparingRoom);
    }
    if (path.endsWith(sessionPath)) return Response.json(savedSession);
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  const router = createMemoryRouter(routes, { initialEntries: [sessionPath] });
  const { Wrapper } = providers();
  render(
    <Wrapper>
      <RouterProvider router={router} />
    </Wrapper>,
  );

  await screen.findByRole("heading", { name: "Вход ведущего" });
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Электронная почта"), {
    target: { value: hostProfile.email },
  });
  fireEvent.change(screen.getByLabelText("Пароль"), {
    target: { value: "test-password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Войти" }));

  await screen.findByText(savedSession.name);
  expect(router.state.location.pathname).toBe(sessionPath);
  expect(readHostCredentials()).toEqual({
    accessToken: "test-token",
    refreshToken: "issued-refresh",
    expiresAt: expect.any(Number),
  });
  const entry = sessionStorage.getItem(sessionStorage.key(0) ?? "");
  expect(entry).toContain("issued-refresh");
  expect(entry).not.toContain("test-password");
  router.dispose();
});

it("сохраняет выданный токен, пока /me недоступен, и восстанавливает вход после reload", async () => {
  let profileUnavailable = true;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, options) => {
    if (String(input).endsWith("/auth/login")) {
      return Response.json({
        tokenType: "Bearer",
        expiresIn: 3600,
        accessToken: "issued-token",
        refreshToken: "issued-refresh",
      });
    }
    expect(new Headers(options?.headers).get("Authorization")).toBe(
      "Bearer issued-token",
    );
    return profileUnavailable
      ? new Response(null, { status: 503 })
      : Response.json(hostProfile);
  });
  vi.stubGlobal("fetch", fetch);
  const app = providers();
  app.queryClient.setDefaultOptions({ queries: { retry: false } });
  const login = renderHook(useAuth, { wrapper: app.Wrapper });
  await act(async () => {
    await expect(
      login.result.current.login({
        email: hostProfile.email,
        password: "example-password",
      }),
    ).rejects.toMatchObject({ status: 503 });
  });
  await waitFor(() => expect(login.result.current.status).toBe("unavailable"));
  expect(readHostCredentials()?.accessToken).toBe("issued-token");
  login.unmount();
  profileUnavailable = false;
  const restored = renderHook(useAuth, { wrapper: providers().Wrapper });
  await waitFor(() =>
    expect(restored.result.current.user).toEqual(hostProfile),
  );
  expect(
    fetch.mock.calls.filter(([url]) => String(url).endsWith("/auth/login")),
  ).toHaveLength(1);
});

it("после истечения срока не отправляет сохранённый токен в /me", () => {
  writeHostCredentials({
    accessToken: "expired-token",
    expiresAt: Date.now() - 1,
  });
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(useAuth, { wrapper: providers().Wrapper });
  expect(result.current.status).toBe("anonymous");
  expect(readHostCredentials()).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it("после регистрации сохраняет returnTo и возвращается на лендинг одним нажатием Назад", async () => {
  const destination = sessionPath + "?source=invite#csv";
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>(async (input) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/auth/login"))
        return Response.json({
          tokenType: "Bearer",
          expiresIn: 3600,
          accessToken: "token",
          refreshToken: "issued-refresh",
        });
      if (path.endsWith("/auth/me") || path.endsWith("/auth/register"))
        return Response.json(hostProfile);
      if (path.endsWith("/state")) return Response.json(preparingRoom);
      if (path.endsWith("/tasks")) return Response.json(emptyQueue);
      return Response.json(savedSession);
    }),
  );
  const router = createMemoryRouter(routes, {
    initialEntries: [paths.home, destination],
  });
  const { Wrapper } = providers();
  render(
    <Wrapper>
      <RouterProvider router={router} />
    </Wrapper>,
  );
  await screen.findByRole("heading", { name: "Вход ведущего" });
  fireEvent.click(screen.getByRole("link", { name: "Зарегистрироваться" }));
  await screen.findByRole("heading", { name: "Регистрация ведущего" });
  expect(router.state.location.search).toBe(
    new URL(authPath(paths.register, destination), "https://app.test").search,
  );
  fireEvent.change(screen.getByLabelText(/^Имя/), {
    target: { value: hostProfile.displayName },
  });
  fireEvent.change(screen.getByLabelText("Электронная почта"), {
    target: { value: hostProfile.email },
  });
  fireEvent.change(screen.getByLabelText("Пароль"), {
    target: { value: "test-password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Зарегистрироваться" }));
  await screen.findByRole("heading", { name: "Вход ведущего" });
  fireEvent.change(screen.getByLabelText("Электронная почта"), {
    target: { value: hostProfile.email },
  });
  fireEvent.change(screen.getByLabelText("Пароль"), {
    target: { value: "test-password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Войти" }));
  await screen.findByText(savedSession.name);
  expect(router.state.location).toMatchObject({
    pathname: sessionPath,
    search: "?source=invite",
    hash: "#csv",
  });
  await act(async () => {
    await router.navigate(-1);
  });
  expect(router.state.location.pathname).toBe(paths.home);
  router.dispose();
});

it("сверяет последнюю сессию с сервером и изолирует указатель по Host", async () => {
  storedHost();
  let profile = hostProfile;
  let status = savedSession.status;
  let failure: number | undefined;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    if (String(input).endsWith("/auth/me")) return Response.json(profile);
    if (failure) return new Response(null, { status: failure });
    return Response.json({ ...savedSession, status });
  });
  vi.stubGlobal("fetch", fetch);
  const { Wrapper } = providers();
  const original = renderHook(
    () => {
      useRememberSession(savedSession);
      return useLastSession();
    },
    { wrapper: Wrapper },
  );
  await waitFor(() =>
    expect(original.result.current.session).toEqual(savedSession),
  );
  original.unmount();

  const restored = renderHook(useLastSession, { wrapper: providers().Wrapper });
  await waitFor(() =>
    expect(restored.result.current.lastSessionId).toBe(savedSession.id),
  );
  for (const [serverStatus, route] of [
    ["CREATED", paths.session(savedSession.id)],
    ["TASKS_IMPORTED", paths.session(savedSession.id)],
    ["IN_PROGRESS", paths.estimate(savedSession.id)],
    ["COMPLETED", paths.summary(savedSession.id)],
  ] as const) {
    status = serverStatus;
    await act(async () => {
      await expect(restored.result.current.resolveLastSession()).resolves.toBe(
        route,
      );
    });
  }
  failure = 503;
  await act(async () => {
    await expect(
      restored.result.current.resolveLastSession(),
    ).rejects.toMatchObject({ status: 503 });
  });
  expect(restored.result.current.lastSessionId).toBe(savedSession.id);
  restored.unmount();

  profile = { ...hostProfile, id: "918910d3-affa-43b5-b1cc-5a2ef5f5630d" };
  const other = renderHook(
    () => ({ auth: useAuth(), last: useLastSession() }),
    {
      wrapper: providers().Wrapper,
    },
  );
  await waitFor(() => expect(other.result.current.auth.user).toEqual(profile));
  expect(other.result.current.last.lastSessionId).toBeNull();
  other.unmount();

  profile = hostProfile;
  failure = 404;
  const unavailable = renderHook(useLastSession, {
    wrapper: providers().Wrapper,
  });
  await waitFor(() =>
    expect(unavailable.result.current.error?.status).toBe(404),
  );
  await act(async () => {
    await expect(
      unavailable.result.current.resolveLastSession(),
    ).resolves.toBeNull();
  });
  expect(unavailable.result.current.lastSessionId).toBeNull();
});

it.each([false, true])(
  "возвращает из итогов в лобби с внутренней историей и без неё (%s)",
  async (direct) => {
    storedHost();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>(async (input) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/auth/me")) return Response.json(hostProfile);
        if (path.endsWith("/state")) return Response.json(preparingRoom);
        if (path.endsWith("/summary"))
          return Response.json({ ...partialSummary, status: "CREATED" });
        if (path.endsWith("/tasks")) return Response.json(emptyQueue);
        return Response.json(savedSession);
      }),
    );
    const router = createMemoryRouter(routes, {
      initialEntries: [
        paths.home,
        direct ? paths.summary(savedSession.id) : sessionPath,
      ],
    });
    const { Wrapper } = providers();
    render(
      <Wrapper>
        <RouterProvider router={router} />
      </Wrapper>,
    );
    if (!direct)
      fireEvent.click(
        await screen.findByRole("link", { name: "Посмотреть итоги" }),
      );
    fireEvent.click(await screen.findByRole("link", { name: "В лобби" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(sessionPath),
    );
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe(paths.home);
    router.dispose();
  },
);

it("возвращает из создания другой сессии в исходное лобби", async () => {
  storedHost();
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>(async (input) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/auth/me")) return Response.json(hostProfile);
      if (path.endsWith("/state")) return Response.json(preparingRoom);
      if (path.endsWith("/tasks")) return Response.json(emptyQueue);
      return Response.json(savedSession);
    }),
  );
  const router = createMemoryRouter(routes, {
    initialEntries: [paths.home, sessionPath],
  });
  const { Wrapper } = providers();
  render(
    <Wrapper>
      <RouterProvider router={router} />
    </Wrapper>,
  );
  fireEvent.click(
    await screen.findByRole("link", { name: "Создать другую сессию" }),
  );
  fireEvent.click(await screen.findByRole("link", { name: /Назад/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe(sessionPath));
  await act(async () => {
    await router.navigate(-1);
  });
  expect(router.state.location.pathname).toBe(paths.home);
  router.dispose();
});

it("восстанавливает профиль и очищает приватное состояние при 401", async () => {
  storedHost();
  let expired = false;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    if (String(input).endsWith("/auth/me")) return Response.json(hostProfile);
    if (expired)
      return Response.json(
        { code: "HTTP_401", message: "Необходим вход." },
        { status: 401 },
      );
    return Response.json(savedSession);
  });
  vi.stubGlobal("fetch", fetch);
  const { Wrapper, queryClient } = providers();
  const { result } = renderHook(
    () => ({ auth: useAuth(), session: useSession(savedSession.id) }),
    { wrapper: Wrapper },
  );

  await waitFor(() =>
    expect(result.current.session.data).toEqual(savedSession),
  );
  expect(result.current.auth.status).toBe("authenticated");
  expired = true;
  await act(async () => {
    await expect(result.current.session.refresh()).rejects.toBeDefined();
  });

  await waitFor(() => expect(result.current.auth.status).toBe("anonymous"));
  expect(result.current.session.data).toBeUndefined();
  expect(readHostCredentials()).toBeNull();
  expect(
    queryClient.getQueryData([
      "host",
      hostProfile.id,
      "sessions",
      savedSession.id,
    ]),
  ).toBeUndefined();
});

it("повторяет неопределённое создание с исходным ключом и создаёт новый ключ для следующего действия", async () => {
  storedHost();
  let creates = 0;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    if (String(input).endsWith("/auth/me")) return Response.json(hostProfile);
    creates++;
    if (creates === 1) throw new TypeError("Connection closed");
    return Response.json(savedSession, { status: 201 });
  });
  vi.stubGlobal("fetch", fetch);
  const { Wrapper } = providers();
  const { result } = renderHook(
    () => ({ auth: useAuth(), create: useCreateSession() }),
    { wrapper: Wrapper },
  );
  await waitFor(() => expect(result.current.auth.status).toBe("authenticated"));

  onlineManager.setOnline(false);
  await act(async () => {
    await expect(
      result.current.create.createSession("  Спринт  "),
    ).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  });
  onlineManager.setOnline(true);
  await act(async () => {
    await expect(result.current.create.retryCreation()).resolves.toEqual(
      savedSession,
    );
  });
  await act(async () => {
    await result.current.create.createSession("Спринт");
  });

  const requestOptions = fetch.mock.calls
    .filter(([, options]) => options?.method === "POST")
    .map(([, options]) => options);
  const keys = requestOptions.map((options) =>
    new Headers(options?.headers).get("Idempotency-Key"),
  );
  expect(keys).toHaveLength(3);
  expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
  expect(requestOptions[0]?.body).toBe('{"name":"Спринт"}');
});

it("открывает маршрут участника без авторизации и обращения к API", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const router = createMemoryRouter(routes, {
    initialEntries: ["/join/TEST-01"],
  });
  const { Wrapper } = providers();
  render(
    <Wrapper>
      <RouterProvider router={router} />
    </Wrapper>,
  );

  await screen.findByRole("heading", { name: "Подключение участника" });
  expect(fetch).not.toHaveBeenCalled();
  expect(router.state.location.pathname).toBe("/join/TEST-01");
  router.dispose();
});

it.each([
  "https://example.test/sessions/new",
  "//example.test/sessions/new",
  "/login",
  "/sessions/../login",
  "/\\example.test/sessions/new",
])("отклоняет небезопасный или неподдерживаемый returnTo %s", (value) =>
  expect(safeHostReturnTo(value)).toBe(paths.newSession),
);

it("сохраняет список с завершающим слешем и его фильтр после входа", () => {
  expect(safeHostReturnTo("/sessions/?status=completed#list")).toBe(
    "/sessions?status=completed#list",
  );
});

it.each([403, 404])(
  "скрывает снимок после %s, даже при следующей сетевой ошибке, и восстанавливается после успеха",
  async (status) => {
    storedHost();
    let next = 200;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>(async (url) => {
        if (String(url).endsWith("/auth/me")) return Response.json(hostProfile);
        if (next === 0) throw new TypeError("offline");
        if (next !== 200)
          return Response.json(
            { code: "DENIED", message: "Недоступно" },
            { status: next },
          );
        return Response.json(savedSession);
      }),
    );
    const { Wrapper, queryClient } = providers();
    queryClient.setDefaultOptions({ queries: { retry: false } });
    const { result } = renderHook(() => useSession(savedSession.id), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.data).toEqual(savedSession));

    next = 0;
    await act(async () => {
      await expect(result.current.refresh()).rejects.toMatchObject({
        kind: "network",
      });
    });
    await waitFor(() =>
      expect(result.current).toMatchObject({
        data: savedSession,
        isStale: true,
      }),
    );
    next = status;
    await act(async () => {
      await expect(result.current.refresh()).rejects.toMatchObject({ status });
    });
    await waitFor(() =>
      expect(result.current).toMatchObject({
        data: undefined,
        isStale: false,
        error: { status },
      }),
    );
    next = 0;
    await act(async () => {
      await expect(result.current.refresh()).rejects.toMatchObject({
        kind: "network",
      });
    });
    expect(result.current.data).toBeUndefined();
    next = 200;
    await act(async () => {
      await expect(result.current.refresh()).resolves.toEqual(savedSession);
    });
    await waitFor(() =>
      expect(result.current).toMatchObject({
        data: savedSession,
        isStale: false,
        error: null,
      }),
    );
  },
);

it("восстанавливает создание после таймаута и повторной загрузки, изолирует аккаунты и очищает запись", async () => {
  storedHost();
  let profile = hostProfile;
  const otherId = "3b416b29-3f1a-4dce-89f2-327eb39de7db";
  let creates = 0;
  const fetch = vi.fn<typeof globalThis.fetch>(async (url) => {
    if (String(url).endsWith("/auth/me")) return Response.json(profile);
    if (++creates === 1) return new Promise<Response>(() => {});
    return Response.json(savedSession, { status: 201 });
  });
  vi.stubGlobal("fetch", fetch);
  const mount = () =>
    renderHook(() => ({ auth: useAuth(), create: useCreateSession() }), {
      wrapper: providers().Wrapper,
    });
  const initial = mount();
  await waitFor(() =>
    expect(initial.result.current.auth.status).toBe("authenticated"),
  );
  vi.useFakeTimers();
  await act(async () => {
    const failure = expect(
      initial.result.current.create.createSession("  Original  "),
    ).rejects.toMatchObject({ kind: "timeout" });
    await vi.advanceTimersByTimeAsync(defaultTimeoutMs);
    await failure;
  });
  vi.useRealTimers();
  initial.unmount();
  const storageKey = `planning-poker.host-creation.v1.${hostProfile.id}`;
  expect(
    JSON.parse(sessionStorage.getItem(storageKey) ?? "null"),
  ).toMatchObject({ hostId: hostProfile.id, name: "Original" });

  profile = { ...hostProfile, id: otherId };
  const other = mount();
  await waitFor(() =>
    expect(other.result.current.auth.status).toBe("authenticated"),
  );
  expect(other.result.current.create.pendingCreation).toBeNull();
  await act(async () => {
    await expect(
      other.result.current.create.retryCreation(),
    ).rejects.toMatchObject({ code: "NO_CREATION_TO_RECOVER" });
  });
  other.unmount();

  profile = hostProfile;
  const restored = mount();
  await waitFor(() =>
    expect(restored.result.current.create.pendingCreation).toEqual({
      name: "Original",
    }),
  );
  await act(async () => {
    await expect(
      restored.result.current.create.createSession("Original"),
    ).rejects.toMatchObject({ code: "CREATION_RECOVERY_REQUIRED" });
  });
  await act(async () => {
    await expect(
      restored.result.current.create.retryCreation(),
    ).resolves.toEqual(savedSession);
  });
  expect(sessionStorage.getItem(storageKey)).toBeNull();
  await act(async () => {
    await restored.result.current.create.createSession("Original");
  });
  const posts = fetch.mock.calls
    .map(([, options]) => options)
    .filter((options) => options?.method === "POST");
  const keys = posts.map((options) =>
    new Headers(options?.headers).get("Idempotency-Key"),
  );
  expect(keys).toHaveLength(3);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
  expect(posts.map((options) => options?.body)).toEqual(
    Array(3).fill('{"name":"Original"}'),
  );
});

it("оставляет повтор после 429, очищает определённый отказ и создаёт новый ключ после отказа от восстановления", async () => {
  storedHost();
  const outcomes = [
    { status: 429, code: "HTTP_429" },
    { status: 400, code: "INVALID_SESSION_NAME" },
    { status: 503, code: "DATABASE_UNAVAILABLE" },
  ];
  const fetch = vi.fn<typeof globalThis.fetch>(async (url) => {
    if (String(url).endsWith("/auth/me")) return Response.json(hostProfile);
    const failed = outcomes.shift();
    return failed
      ? Response.json(
          { code: failed.code, message: "Проверьте запрос" },
          { status: failed.status },
        )
      : Response.json(savedSession, { status: 201 });
  });
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(
    () => ({ auth: useAuth(), create: useCreateSession() }),
    { wrapper: providers().Wrapper },
  );
  await waitFor(() => expect(result.current.auth.status).toBe("authenticated"));

  await act(async () => {
    await expect(
      result.current.create.createSession("Первое"),
    ).rejects.toMatchObject({ status: 429 });
  });
  expect(result.current.create.pendingCreation).toEqual({ name: "Первое" });
  await act(async () => {
    await expect(result.current.create.retryCreation()).rejects.toMatchObject({
      code: "INVALID_SESSION_NAME",
    });
  });
  expect(result.current.create.pendingCreation).toBeNull();
  await act(async () => {
    await expect(
      result.current.create.createSession("Второе"),
    ).rejects.toMatchObject({ status: 503 });
  });
  expect(result.current.create.pendingCreation).toEqual({ name: "Второе" });
  act(() => result.current.create.discardCreation());
  expect(result.current.create.pendingCreation).toBeNull();
  await act(async () => {
    await result.current.create.createSession("Второе");
  });

  const keys = fetch.mock.calls
    .filter(([, options]) => options?.method === "POST")
    .map(([, options]) => new Headers(options?.headers).get("Idempotency-Key"));
  expect(keys).toHaveLength(4);
  expect(keys[0]).toBe(keys[1]);
  expect(new Set(keys).size).toBe(3);
});
