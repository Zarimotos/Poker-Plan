import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createHttpClient } from "../src/api/client/http";

const client = createHttpClient("http://localhost:5168/api/v1/");

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("HTTP-клиент", () => {
  it("передаёт Bearer, ключ идемпотентности, JSON и сигнал", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(Response.json({ id: "42" }, { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    const { signal } = new AbortController();

    const result = await client.request("/sessions", {
      method: "POST",
      token: "opaque-token",
      headers: { "Idempotency-Key": "action-key" },
      body: { name: "Сессия" },
      signal,
      schema: z.object({ id: z.string() }),
    });

    expect(result).toEqual({ id: "42" });
    const [url, options] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("http://localhost:5168/api/v1/sessions");
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(options?.signal?.aborted).toBe(false);
    expect(options?.body).toBe('{"name":"Сессия"}');
    const headers = new Headers(options?.headers);
    expect(headers.get("Authorization")).toBe("Bearer opaque-token");
    expect(headers.get("Idempotency-Key")).toBe("action-key");
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("передаёт FormData без ручного Content-Type и принимает 204", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    const body = new FormData();
    body.append("file", new File(["ID,Title,SP"], "tasks.csv"));

    await expect(
      client.request("/csv/test", { method: "POST", body }),
    ).resolves.toBeUndefined();
    const options = fetch.mock.calls[0]?.[1];
    expect(options?.body).toBe(body);
    expect(new Headers(options?.headers).has("Content-Type")).toBe(false);
  });

  it("сохраняет предметную ошибку API и обрабатывает ответ прокси без JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(
          Response.json(
            { code: "OWNER_REQUIRED", message: "Только для ведущего." },
            { status: 403 },
          ),
        )
        .mockResolvedValueOnce(
          new Response("<html>Bad Gateway</html>", { status: 502 }),
        ),
    );

    await expect(client.request("/sessions/test")).rejects.toMatchObject({
      kind: "http",
      status: 403,
      code: "OWNER_REQUIRED",
      message: "Только для ведущего.",
    });
    await expect(client.request("/sessions/test")).rejects.toMatchObject({
      kind: "http",
      status: 502,
      code: "HTTP_502",
    });
  });

  it("различает сетевую ошибку, повреждённый успешный ответ и отмену", async () => {
    const aborted = new DOMException("Aborted", "AbortError");
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof globalThis.fetch>()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(
          new Response("{", {
            headers: { "Content-Type": "application/json" },
          }),
        )
        .mockRejectedValueOnce(aborted),
    );

    const options = { schema: z.object({ id: z.string() }) };
    await expect(
      client.request("/sessions/test", options),
    ).rejects.toMatchObject({
      kind: "network",
      code: "NETWORK_ERROR",
    });
    await expect(
      client.request("/sessions/test", options),
    ).rejects.toMatchObject({
      kind: "invalid-response",
      status: 200,
    });
    await expect(client.request("/sessions/test", options)).rejects.toBe(
      aborted,
    );
  });

  it.each(["headers", "body"])(
    "прерывает запрос по общему таймауту на этапе %s",
    async (stage) => {
      vi.useFakeTimers();
      const fetch = vi.fn<typeof globalThis.fetch>(async () => {
        if (stage === "headers") return new Promise<Response>(() => {});
        await new Promise((resolve) => setTimeout(resolve, 20));
        return new Response(new ReadableStream(), {
          headers: { "Content-Type": "application/json" },
        });
      });
      vi.stubGlobal("fetch", fetch);
      const failure = expect(
        client.request("/slow", {
          timeoutMs: 50,
          schema: z.object({ id: z.string() }),
        }),
      ).rejects.toMatchObject({ kind: "timeout", code: "REQUEST_TIMEOUT" });
      await vi.advanceTimersByTimeAsync(50);
      await failure;
      expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    },
  );

  it("сохраняет причину внешней отмены и очищает таймер", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise(() => {}));
    vi.stubGlobal("fetch", fetch);
    const controller = new AbortController();
    const reason = new DOMException("User cancelled", "AbortError");
    const failure = expect(
      client.request("/slow", { signal: controller.signal, timeoutMs: 50 }),
    ).rejects.toBe(reason);
    controller.abort(reason);
    await failure;
    expect(vi.getTimerCount()).toBe(0);
    await expect(
      client.request("/slow", { signal: controller.signal }),
    ).rejects.toBe(reason);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
