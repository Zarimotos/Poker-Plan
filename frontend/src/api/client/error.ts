export class ApiError extends Error {
  constructor(
    public readonly kind:
      "http" | "network" | "timeout" | "invalid-response" | "client",
    public readonly code: string,
    message: string,
    public readonly status?: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function isOutcomeUncertain(error: unknown) {
  return (
    isTemporaryFailure(error) ||
    (error instanceof ApiError && error.kind === "invalid-response")
  );
}

export function isTemporaryFailure(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    (error.kind === "network" ||
      error.kind === "timeout" ||
      (error.status ?? 0) >= 500)
  );
}

export function isUnavailable(error: unknown): error is ApiError {
  return (
    error instanceof ApiError && (error.status === 403 || error.status === 404)
  );
}
