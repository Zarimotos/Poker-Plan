import { z } from "zod";
import { ApiError } from "./error";

const errorResponse = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
});

const defaultMessages: Partial<Record<number, string>> = {
  400: "Проверьте введённые данные.",
  401: "Необходим вход.",
  403: "Доступ запрещён.",
  404: "Ресурс не найден.",
  409: "Состояние изменилось. Обновите данные.",
  413: "Файл превышает допустимый размер.",
  415: "Формат файла не поддерживается.",
  422: "Проверьте содержимое загруженного файла.",
  429: "Слишком много запросов. Повторите позже.",
  500: "Сервер не смог выполнить запрос. Повторите позже.",
  503: "Сервис временно недоступен.",
  504: "Сервер не ответил вовремя.",
};

interface RequestOptions {
  download?: boolean;
  method?: "GET" | "POST" | "PUT" | "DELETE";
  token?: string;
  body?: unknown;
  signal?: AbortSignal;
  headers?: HeadersInit;
  timeoutMs?: number;
}

export const defaultTimeoutMs = Number(
  import.meta.env.VITE_HTTP_TIMEOUT_MS || 15_000,
);

function apiBaseUrl(value: string) {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "Укажите абсолютный HTTP(S) URL API без параметров и учётных данных.",
    );
  }
  return url.href.replace(/\/+$/, "");
}

function invalidResponse(status: number) {
  return new ApiError(
    "invalid-response",
    "INVALID_API_RESPONSE",
    "Сервер вернул неожиданный ответ.",
    status,
  );
}

function isJson(response: Response) {
  const contentType = response.headers.get("content-type") ?? "";
  return /^(application\/json|[^;]+\+json)(?:\s*;|$)/i.test(contentType);
}

async function readJson(response: Response): Promise<unknown> {
  if (!isJson(response)) return undefined;
  try {
    return await response.json();
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

export type Download = { file: Blob; contentDisposition: string | null };

export function createHttpClient(baseUrl: string) {
  const base = apiBaseUrl(baseUrl);

  async function request(
    path: `/${string}`,
    options: RequestOptions & { download: true },
  ): Promise<Download>;
  async function request<T>(
    path: `/${string}`,
    options: RequestOptions & { schema: z.ZodType<T> },
  ): Promise<T>;
  async function request(
    path: `/${string}`,
    options?: RequestOptions,
  ): Promise<void>;
  async function request<T>(
    path: `/${string}`,
    {
      method = "GET",
      download,
      token,
      body,
      signal,
      headers: initialHeaders,
      schema,
      timeoutMs = defaultTimeoutMs,
    }: RequestOptions & {
      schema?: z.ZodType<T>;
    } = {},
  ): Promise<T | Download | void> {
    signal?.throwIfAborted();
    if (
      !Number.isInteger(timeoutMs) ||
      timeoutMs <= 0 ||
      timeoutMs > 2_147_483_647
    ) {
      throw new ApiError(
        "client",
        "INVALID_TIMEOUT",
        "Укажите допустимый таймаут HTTP-запроса.",
      );
    }
    const headers = new Headers(initialHeaders);
    headers.set(
      "Accept",
      download ? "text/csv, application/json" : "application/json",
    );
    if (token) headers.set("Authorization", `Bearer ${token}`);

    let payload: BodyInit | undefined;
    if (body instanceof FormData) {
      headers.delete("Content-Type");
      payload = body;
    } else if (body !== undefined) {
      headers.set("Content-Type", "application/json");
      payload = JSON.stringify(body);
    }

    const controller = new AbortController();
    const forwardAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", forwardAbort, { once: true });
    let response: Response | undefined;
    let data: unknown;
    let abortListener: (() => void) | undefined;
    const aborted = new Promise<never>((_, reject) => {
      abortListener = () => reject(controller.signal.reason);
      controller.signal.addEventListener("abort", abortListener, {
        once: true,
      });
    });
    const timer = setTimeout(() => {
      controller.abort(
        new ApiError(
          "timeout",
          "REQUEST_TIMEOUT",
          "Истекло время ожидания ответа сервера. Проверьте результат перед повтором.",
          response?.status,
        ),
      );
    }, timeoutMs);
    try {
      const received = await Promise.race([
        fetch(`${base}${path}`, {
          method,
          headers,
          body: payload,
          signal: controller.signal,
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
        }),
        aborted,
      ]);
      response = received;
      if (response.ok && download) {
        if (
          !/^text\/csv(?:\s*;|$)/i.test(
            response.headers.get("content-type") ?? "",
          )
        ) {
          throw invalidResponse(response.status);
        }
        const file = await Promise.race([response.blob(), aborted]);
        return {
          file,
          contentDisposition: response.headers.get("content-disposition"),
        };
      }
      if (!response.ok || (schema && response.status !== 204)) {
        data = await Promise.race([readJson(response), aborted]);
      }
      if (response.body && !response.bodyUsed) {
        void response.body.cancel().catch(() => {});
      }
    } catch (error) {
      if (controller.signal.aborted) throw controller.signal.reason;
      if (error instanceof ApiError) throw error;
      if (
        signal?.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        throw error;
      }
      const message =
        typeof navigator !== "undefined" && !navigator.onLine
          ? "Нет подключения к интернету."
          : "Не удалось связаться с сервером. Проверьте подключение и повторите запрос.";
      throw new ApiError("network", "NETWORK_ERROR", message, response?.status);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", forwardAbort);
      if (abortListener)
        controller.signal.removeEventListener("abort", abortListener);
    }

    if (!response.ok) {
      const result = errorResponse.safeParse(data);
      throw new ApiError(
        "http",
        result.success ? result.data.code : `HTTP_${response.status}`,
        result.success
          ? result.data.message
          : (defaultMessages[response.status] ??
              "Не удалось выполнить запрос."),
        response.status,
        data,
      );
    }
    if (!schema) return;

    const result = schema.safeParse(data);
    if (!result.success) throw invalidResponse(response.status);
    return result.data;
  }

  return { request, base };
}

export const http = createHttpClient(
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5168/api/v1",
);
