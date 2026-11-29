import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "../api/client/error";

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        networkMode: "always",
        retry: (failureCount, error) =>
          failureCount < 1 &&
          error instanceof ApiError &&
          (error.kind === "network" ||
            (error.kind === "http" &&
              error.status !== undefined &&
              error.status >= 500)),
      },
      mutations: { networkMode: "always", retry: false },
    },
  });
}
