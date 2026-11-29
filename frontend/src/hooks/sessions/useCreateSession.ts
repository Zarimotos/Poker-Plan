import { useMutation } from "@tanstack/react-query";
import { useRef } from "react";
import { ApiError } from "../../api/client/error";
import { sessionNameSchema, sessionsApi } from "../../api/sessions/sessions";
import type { Session } from "../../api/sessions/sessions";
import { useAuthContext } from "../auth/auth-context";

interface CreationAttempt {
  name: string;
  key: string;
}

export function useCreateSession() {
  const { runAsHost } = useAuthContext();
  const attempt = useRef<CreationAttempt | null>(null);
  const submitting = useRef(false);
  const mutation = useMutation<Session, ApiError, string>({
    mutationFn: async (name) => {
      const result = sessionNameSchema.safeParse(name);
      if (!result.success) {
        throw new ApiError(
          "client",
          "INVALID_SESSION_NAME",
          "Введите название от 1 до 100 символов.",
        );
      }
      const current =
        attempt.current?.name === result.data
          ? attempt.current
          : { name: result.data, key: crypto.randomUUID() };
      attempt.current = current;

      try {
        const session = await runAsHost((token) =>
          sessionsApi.create(token, current.name, current.key),
        );
        attempt.current = null;
        return session;
      } catch (error) {
        const outcomeUnknown =
          error instanceof ApiError &&
          (error.kind === "network" ||
            error.kind === "invalid-response" ||
            (error.status ?? 0) >= 500);
        if (!outcomeUnknown) attempt.current = null;
        throw error;
      }
    },
  });

  async function createSession(name: string) {
    if (submitting.current) {
      throw new ApiError(
        "client",
        "CREATE_PENDING",
        "Создание сессии уже выполняется.",
      );
    }
    submitting.current = true;
    try {
      return await mutation.mutateAsync(name);
    } finally {
      submitting.current = false;
    }
  }

  return {
    createSession,
    isPending: mutation.isPending,
    error: mutation.error,
  };
}
