import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "../src/api/client/error";
import { createHostAuthorization } from "../src/hooks/auth/host-authorization";
import {
  readHostCredentials,
  writeHostCredentials,
} from "../src/hooks/auth/host-session-storage";

const pair = {
  accessToken: "old-access",
  refreshToken: "old-refresh",
  expiresAt: 1,
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const next = {
  accessToken: "new-access",
  refreshToken: "new-refresh",
  expiresAt: Date.now() + 60_000,
};

afterEach(() => {
  sessionStorage.clear();
  vi.useRealTimers();
});

it("refresh single-flight for expired access and atomic rotation in sessionStorage", async () => {
  const response = deferred<typeof pair>();
  const rotate = vi.fn(() => response.promise);
  const auth = createHostAuthorization(
    pair,
    rotate,
    writeHostCredentials,
    vi.fn(),
  );
  const get = vi.fn(async (token: string) => token);
  const reads = [auth.run(get), auth.run(get), auth.run(get)];
  expect(rotate).toHaveBeenCalledExactlyOnceWith("old-refresh");
  response.resolve(next);
  await expect(Promise.all(reads)).resolves.toEqual(
    Array(3).fill("new-access"),
  );
  expect(readHostCredentials()).toEqual(next);
});

it("parallel 401 responses use the already rotated pair and retry each request at most once", async () => {
  const slow = deferred<void>();
  const expired = new ApiError("http", "HTTP_401", "expired", 401);
  const input = { ...pair, expiresAt: Date.now() + 60_000 };
  const rotate = vi.fn(async () => next);
  const auth = createHostAuthorization(input, rotate, vi.fn(), vi.fn());
  const slowRead = auth.run(async (token) => {
    if (token === pair.accessToken) {
      await slow.promise;
      throw expired;
    }
    return token;
  });
  await expect(
    auth.run(async (token) => {
      if (token === pair.accessToken) throw expired;
      return token;
    }),
  ).resolves.toBe(next.accessToken);
  slow.resolve();
  await expect(slowRead).resolves.toBe(next.accessToken);
  expect(rotate).toHaveBeenCalledTimes(1);
});

it("definitive refresh refusal clears the pair and stops retries", async () => {
  const rotate = vi
    .fn()
    .mockRejectedValue(new ApiError("http", "HTTP_401", "expired", 401));
  const auth = createHostAuthorization(
    pair,
    rotate,
    writeHostCredentials,
    vi.fn(),
  );
  writeHostCredentials(pair);
  await expect(auth.run(vi.fn())).rejects.toMatchObject({
    code: "AUTH_REQUIRED",
  });
  expect(readHostCredentials()).toBeNull();
  await expect(auth.run(vi.fn())).rejects.toMatchObject({
    code: "AUTH_REQUIRED",
  });
  expect(rotate).toHaveBeenCalledTimes(1);
});

it("logout during refresh ignores the late pair and invalidates previous identity callbacks", async () => {
  const response = deferred<typeof pair>();
  const auth = createHostAuthorization(
    pair,
    () => response.promise,
    writeHostCredentials,
    vi.fn(),
  );
  const oldIdentity = auth.snapshot().identity;
  const operation = vi.fn();
  const result = auth.run(operation, oldIdentity);
  auth.replace(null);
  auth.replace({ ...next, accessToken: "other-account" });
  response.resolve(next);
  await expect(result).rejects.toMatchObject({ code: "AUTH_REQUIRED" });
  await expect(auth.run(operation, oldIdentity)).rejects.toMatchObject({
    code: "AUTH_REQUIRED",
  });
  expect(readHostCredentials()?.accessToken).toBe("other-account");
  expect(operation).not.toHaveBeenCalled();
});

it("preserves temporary refresh uncertainty, then permits one recovery attempt", async () => {
  vi.useFakeTimers();
  const rotate = vi
    .fn()
    .mockRejectedValue(
      new ApiError("network", "NETWORK_ERROR", "connection lost"),
    );
  const auth = createHostAuthorization(
    pair,
    rotate,
    writeHostCredentials,
    vi.fn(),
  );
  await expect(auth.run(vi.fn())).rejects.toMatchObject({
    code: "NETWORK_ERROR",
  });
  expect(readHostCredentials()).toMatchObject({
    refreshToken: pair.refreshToken,
    uncertainRefreshes: 1,
  });
  await expect(auth.run(vi.fn())).rejects.toMatchObject({
    code: "NETWORK_ERROR",
  });
  expect(rotate).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(3_000);
  await expect(auth.run(vi.fn())).rejects.toMatchObject({
    code: "AUTH_REQUIRED",
  });
  expect(rotate).toHaveBeenCalledTimes(2);
  expect(readHostCredentials()).toBe(null);
});
