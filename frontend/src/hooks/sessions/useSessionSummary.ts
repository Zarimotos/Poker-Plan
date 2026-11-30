import { useMutation } from "@tanstack/react-query";
import { ApiError, isTemporaryFailure } from "../../api/client/error";
import { workflowApi } from "../../api/sessions/workflow";
import type { Session } from "../../api/sessions/sessions";
import { useSessionResource, useSessionScope } from "./useSessionScope";

export type { SessionSummary } from "../../api/sessions/workflow";

export function useSessionSummary(sessionId: string | undefined) {
  const scope = useSessionScope(sessionId);
  const summary = useSessionResource(scope, "summary", workflowApi.summary);
  const { data, error, isStale, isLoading, isRefreshing, refresh } = summary;
  const canComplete =
    data?.status === "IN_PROGRESS" &&
    data.totalTasks > 0 &&
    data.estimatedTasks === data.totalTasks &&
    !error &&
    !isRefreshing;

  const mutation = useMutation<Session, ApiError, void>({
    mutationKey: [...scope.key, "complete"],
    mutationFn: async () => {
      try {
        return await scope.command(
          (token, id, session) => {
            const snapshot = summary.requireData();
            if (
              session.status !== "COMPLETED" &&
              (session.status !== "IN_PROGRESS" ||
                snapshot.totalTasks === 0 ||
                snapshot.estimatedTasks !== snapshot.totalTasks)
            ) {
              throw new ApiError(
                "client",
                "UNFINISHED_TASKS",
                "Сначала завершите оценку всех задач.",
              );
            }
            return workflowApi.complete(token, id);
          },
          (result) => {
            scope.updateSession(result);
            void scope.refreshRelated(["summary", "queue", "current"], false);
          },
        );
      } catch (error) {
        if (
          isTemporaryFailure(error) ||
          (error instanceof ApiError &&
            (error.status === 409 || error.kind === "invalid-response"))
        ) {
          void scope.refreshRelated(["summary", "queue", "current"]);
        }
        throw error;
      }
    },
  });

  return {
    data,
    error,
    isStale,
    isLoading,
    isRefreshing,
    refresh,
    canComplete,
    complete: () => mutation.mutateAsync(),
    completeState: { error: mutation.error, isPending: mutation.isPending },
  };
}
