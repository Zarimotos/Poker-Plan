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
  429: "Слишком много запросов. Повторите позже.",
  503: "Сервис временно недоступен.",
  504: "Сервер не ответил вовремя.",
};

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  token?: string;
  body?: unknown;
  signal?: AbortSignal;
  headers?: HeadersInit;
}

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

export function createHttpClient(baseUrl: string) {
  const base = apiBaseUrl(baseUrl);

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
      token,
      body,
      signal,
      headers: initialHeaders,
      schema,
    }: RequestOptions & {
      schema?: z.ZodType<T>;
    } = {},
  ): Promise<T | void> {
    const headers = new Headers(initialHeaders);
    headers.set("Accept", "application/json");
    if (token) headers.set("Authorization", `Bearer ${token}`);

    let payload: BodyInit | undefined;
    if (body instanceof FormData) {
      headers.delete("Content-Type");
      payload = body;
    } else if (body !== undefined) {
      headers.set("Content-Type", "application/json");
      payload = JSON.stringify(body);
    }

    let response: Response;
    let data: unknown;
    try {
      response = await fetch(`${base}${path}`, {
        method,
        headers,
        body: payload,
        signal,
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
      });
      if (!response.ok || (schema && response.status !== 204)) {
        data = await readJson(response);
      }
    } catch (error) {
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
      throw new ApiError("network", "NETWORK_ERROR", message);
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
      );
    }
    if (!schema) return;

    const result = schema.safeParse(data);
    if (!result.success) throw invalidResponse(response.status);
    return result.data;
  }

  return { request };
}

export const http = createHttpClient(
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5168/api/v1",
);
