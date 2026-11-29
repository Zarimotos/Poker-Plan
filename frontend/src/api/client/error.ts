export class ApiError extends Error {
  constructor(
    public readonly kind: "http" | "network" | "invalid-response" | "client",
    public readonly code: string,
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
