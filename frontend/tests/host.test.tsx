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
import { createQueryClient } from "../src/app/query-client";
import { paths, safeHostReturnTo } from "../src/app/paths";
import { routes } from "../src/app/router";
import { AuthProvider } from "../src/hooks/auth/AuthProvider";
import {
  readHostCredentials,
  writeHostCredentials,
} from "../src/hooks/auth/host-session-storage";
import { useAuth } from "../src/hooks/auth/useAuth";
import { useCreateSession } from "../src/hooks/sessions/useCreateSession";
import { useSession } from "../src/hooks/sessions/useSession";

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

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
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
        refreshToken: "discard-me",
      });
    }
    if (path.endsWith("/auth/me")) return Response.json(hostProfile);
    if (
      path.endsWith(sessionPath) &&
      new Headers(options?.headers).get("Authorization") === "Bearer test-token"
    ) {
      return Response.json(savedSession);
    }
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
    expiresAt: expect.any(Number),
  });
  const entry = sessionStorage.getItem(sessionStorage.key(0) ?? "");
  expect(entry).not.toContain("discard-me");
  expect(entry).not.toContain("test-password");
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
    await expect(
      result.current.create.createSession("Спринт"),
    ).resolves.toEqual(savedSession);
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
