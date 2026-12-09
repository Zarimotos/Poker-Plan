import { QueryClient } from "@tanstack/react-query";
import { isTemporaryFailure, isUnavailable } from "../api/client/error";

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        networkMode: "always",
        retry: (failureCount, error) =>
          failureCount < 1 &&
          !isUnavailable(error) &&
          isTemporaryFailure(error),
      },
      mutations: { networkMode: "always", retry: false },
    },
  });
}
