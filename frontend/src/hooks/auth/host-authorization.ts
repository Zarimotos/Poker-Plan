import { ApiError, isOutcomeUncertain } from "../../api/client/error";
import type { HostCredentials } from "./host-session-storage";

export const authRequired = () =>
  new ApiError("client", "AUTH_REQUIRED", "Необходим повторный вход.");

export function createHostAuthorization(
  initial: HostCredentials | null,
  rotate: (refreshToken: string) => Promise<HostCredentials>,
  persist: (credentials: HostCredentials | null) => void,
  onIdentityChange: () => void,
) {
  let state = { credentials: initial, identity: 0, tokenVersion: 0 };
  const listeners = new Set<() => void>();
  const read = () => state.credentials;
  let generation = 0;
  let flight: Promise<HostCredentials> | undefined;
  let retryAfter = 0;
  let lastError: unknown;

  function reset() {
    generation++;
    flight = undefined;
    retryAfter = 0;
    lastError = undefined;
  }

  function update(
    credentials: HostCredentials | null,
    identityChanged = credentials === null,
  ) {
    if (identityChanged) onIdentityChange();
    state = {
      credentials,
      identity: generation,
      tokenVersion:
        state.tokenVersion +
        Number(state.credentials?.accessToken !== credentials?.accessToken),
    };
    persist(credentials);
    listeners.forEach((listener) => listener());
  }

  async function refresh(credentials: HostCredentials, expected: number) {
    if (expected !== generation) throw authRequired();
    const current = read();
    if (!current) throw authRequired();
    if (current.accessToken !== credentials.accessToken) return current;
    if (flight) return flight;
    if (!current.refreshToken) {
      reset();
      update(null);
      throw authRequired();
    }
    if (Date.now() < retryAfter) throw lastError;
    const token = current.refreshToken;
    const pending = (async () => {
      try {
        const next = await rotate(token);
        if (generation !== expected) throw authRequired();
        update(next);
        retryAfter = 0;
        return next;
      } catch (error) {
        if (generation !== expected) throw authRequired();
        if (
          (error instanceof ApiError && error.status === 401) ||
          (isOutcomeUncertain(error) && (current.uncertainRefreshes ?? 0) >= 1)
        ) {
          reset();
          update(null);
          throw authRequired();
        }
        if (isOutcomeUncertain(error)) {
          update({ ...current, uncertainRefreshes: 1 });
        }
        retryAfter =
          Date.now() +
          (error instanceof ApiError && error.status === 429 ? 60_000 : 3_000);
        lastError = error;
        throw error;
      }
    })();
    flight = pending;
    try {
      return await pending;
    } finally {
      if (flight === pending) flight = undefined;
    }
  }

  async function run<T>(
    operation: (token: string) => Promise<T>,
    expected = generation,
  ): Promise<T> {
    if (expected !== generation) throw authRequired();
    const assertIdentity = () => {
      if (expected !== generation || !read()) throw authRequired();
    };
    let credentials = read();
    if (!credentials) throw authRequired();
    if (credentials.expiresAt <= Date.now()) {
      credentials = await refresh(credentials, expected);
    }
    try {
      const result = await operation(credentials.accessToken);
      assertIdentity();
      return result;
    } catch (error) {
      assertIdentity();
      if (!(
        error instanceof ApiError &&
        error.kind === "http" &&
        error.status === 401
      ))
        throw error;
    }

    const next = await refresh(credentials, expected);
    assertIdentity();
    try {
      const result = await operation(next.accessToken);
      assertIdentity();
      return result;
    } catch (error) {
      assertIdentity();
      if (
        error instanceof ApiError &&
        error.kind === "http" &&
        error.status === 401 &&
        read()?.accessToken === next.accessToken
      ) {
        reset();
        update(null);
      }
      throw error;
    }
  }

  return {
    run,
    read,
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    replace(credentials: HostCredentials | null) {
      reset();
      update(credentials, true);
    },
  };
}
