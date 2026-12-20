import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { ApiError } from "../../api/client/error";
import { sessionNameSchema, sessionsApi } from "../../api/sessions/sessions";
import type { Session } from "../../api/sessions/sessions";
import { useAuthContext } from "../auth/auth-context";
import {
  isCreating,
  parseCreation,
  readCreation,
  setCreating,
  subscribeToCreation,
  writeCreation,
} from "./creation-recovery";

type CreationRequest = { name: string } | { retry: true };

export function useCreateSession() {
  const queryClient = useQueryClient();
  const { auth, runAsHost } = useAuthContext();
  const hostId = auth.status === "authenticated" ? auth.user?.id : undefined;
  const raw = useSyncExternalStore(subscribeToCreation, () =>
    hostId ? readCreation(hostId) : null,
  );
  const isPending = useSyncExternalStore(
    subscribeToCreation,
    () => !!hostId && isCreating(hostId),
  );
  const pending = hostId ? parseCreation(raw, hostId) : null;

  const mutation = useMutation<Session, ApiError, CreationRequest>({
    mutationKey: ["host", hostId, "create-session"],
    mutationFn: async (request) => {
      if (!hostId)
        throw new ApiError("client", "AUTH_REQUIRED", "Необходим вход.");
      if (isCreating(hostId))
        throw new ApiError(
          "client",
          "CREATE_PENDING",
          "Создание сессии уже выполняется.",
        );

      const saved = parseCreation(readCreation(hostId), hostId);
      let operation = saved;
      if ("retry" in request) {
        if (!operation)
          throw new ApiError(
            "client",
            "NO_CREATION_TO_RECOVER",
            "Нет попытки создания для восстановления.",
          );
      } else {
        if (saved)
          throw new ApiError(
            "client",
            "CREATION_RECOVERY_REQUIRED",
            "Восстановите предыдущую попытку или явно откажитесь от неё.",
          );
        const result = sessionNameSchema.safeParse(request.name);
        if (!result.success)
          throw new ApiError(
            "client",
            "INVALID_SESSION_NAME",
            "Введите название от 1 до 100 символов.",
          );
        operation = { hostId, name: result.data, key: crypto.randomUUID() };
        writeCreation(hostId, operation);
      }

      const { name, key } = operation;
      setCreating(hostId, true);
      try {
        const session = await runAsHost((token) =>
          sessionsApi.create(token, name, key),
        );
        writeCreation(hostId, null);
        void queryClient.invalidateQueries({
          queryKey: ["host", hostId, "session-list"],
        });
        return session;
      } catch (error) {
        if (
          error instanceof ApiError &&
          ((error.status === 400 &&
            ["INVALID_SESSION_NAME", "INVALID_IDEMPOTENCY_KEY"].includes(
              error.code,
            )) ||
            (error.status === 409 && error.code === "IDEMPOTENCY_KEY_REUSED"))
        ) {
          writeCreation(hostId, null);
        }
        throw error;
      } finally {
        setCreating(hostId, false);
      }
    },
  });

  return {
    createSession: (name: string) => mutation.mutateAsync({ name }),
    retryCreation: () => mutation.mutateAsync({ retry: true }),
    discardCreation() {
      if (hostId && !isCreating(hostId)) {
        writeCreation(hostId, null);
        mutation.reset();
      }
    },
    pendingCreation: pending ? { name: pending.name } : null,
    createdSession:
      mutation.data?.ownerId === hostId ? mutation.data : undefined,
    isPending: isPending || mutation.isPending,
    error: mutation.error,
  };
}
