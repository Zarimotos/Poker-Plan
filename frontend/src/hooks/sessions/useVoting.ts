import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, isTemporaryFailure } from "../../api/client/error";
import { workflowApi } from "../../api/sessions/workflow";
import type {
  EstimateInput,
  EstimateResult,
} from "../../api/sessions/workflow";
import type { Session } from "../../api/sessions/sessions";
import { useSessionResource, useSessionScope } from "./useSessionScope";

export type {
  CurrentTask,
  EstimateInput,
  EstimateResult,
} from "../../api/sessions/workflow";

const affected = ["queue", "current", "summary"] as const;

export function useVoting(sessionId: string | undefined) {
  const scope = useSessionScope(sessionId);
  const session = scope.session;
  const current = useSessionResource(
    scope,
    "current",
    workflowApi.current,
    session.data?.status === "IN_PROGRESS",
  );
  const [uncertain, setUncertain] = useState<{
    hostId: string | undefined;
    sessionId: string;
    input: EstimateInput;
  }>();
  const retryStoryPoints =
    uncertain &&
    uncertain.hostId === scope.hostId &&
    uncertain.sessionId === scope.id &&
    current.data?.state === "ready" &&
    uncertain.input.taskId === current.data.task.id
      ? uncertain.input.storyPoints
      : undefined;
  const start = useMutation<Session, ApiError, void>({
    mutationKey: [...scope.key, "start"],
    mutationFn: async () => {
      try {
        const result = await scope.command((token, id, snapshot) => {
          if (
            snapshot.status !== "TASKS_IMPORTED" &&
            snapshot.status !== "IN_PROGRESS"
          ) {
            throw new ApiError(
              "client",
              "SESSION_CANNOT_START",
              "Для начала оценки импортируйте задачи.",
            );
          }
          return workflowApi.start(token, id);
        });
        scope.updateSession(result);
        void scope.refreshRelated(affected, false);
        return result;
      } catch (error) {
        if (
          isTemporaryFailure(error) ||
          (error instanceof ApiError &&
            (error.kind === "invalid-response" || error.status === 409))
        ) {
          void scope.refreshRelated(affected);
        }
        throw error;
      }
    },
  });

  const estimate = useMutation<EstimateResult, ApiError, EstimateInput>({
    mutationKey: [...scope.key, "estimate"],
    mutationFn: async (input) => {
      try {
        const result = await scope.command(async (token, id, snapshot) => {
          const task = current.requireData();
          if (
            snapshot.status !== "IN_PROGRESS" ||
            task.state !== "ready" ||
            task.task.id !== input.taskId
          ) {
            throw new ApiError(
              "client",
              "TASK_CHANGED",
              "Текущая задача изменилась. Обновите данные.",
            );
          }
          if (!task.storyPointScale.includes(input.storyPoints)) {
            throw new ApiError(
              "client",
              "INVALID_STORY_POINTS",
              "Выберите числовое значение из шкалы SP.",
            );
          }
          if (
            retryStoryPoints !== undefined &&
            retryStoryPoints !== input.storyPoints
          ) {
            throw new ApiError(
              "client",
              "ESTIMATE_RETRY_REQUIRED",
              `Повторите исходную оценку ${retryStoryPoints} SP.`,
            );
          }
          try {
            return await workflowApi.estimate(token, id, input);
          } catch (error) {
            if (
              isTemporaryFailure(error) ||
              (error instanceof ApiError && error.kind === "invalid-response")
            ) {
              setUncertain({
                hostId: scope.hostId,
                sessionId: id,
                input: { ...input },
              });
            }
            throw error;
          }
        });
        setUncertain((previous) =>
          previous === uncertain ? undefined : previous,
        );
        void scope.refreshRelated(affected);
        return result;
      } catch (error) {
        if (
          isTemporaryFailure(error) ||
          (error instanceof ApiError &&
            (error.kind === "invalid-response" ||
              error.status === 409 ||
              error.code === "TASK_NOT_FOUND"))
        ) {
          void scope.refreshRelated(affected);
        }
        throw error;
      }
    },
  });

  const ready = current.data?.state === "ready";
  return {
    current: current.data,
    hasFinished:
      !!session.data &&
      ((estimate.data?.task.sessionId === scope.id &&
        estimate.data?.hasNextTask === false) ||
        session.data.status === "COMPLETED" ||
        current.data?.state === "finished"),
    canStart:
      session.data?.status === "TASKS_IMPORTED" &&
      !session.error &&
      !session.isRefreshing,
    canEstimate: ready && !current.error && !current.isRefreshing,
    retryStoryPoints,
    error: current.error,
    isStale: current.isStale,
    isLoading: current.isLoading,
    isRefreshing: current.isRefreshing,
    refresh: current.refresh,
    start: () => start.mutateAsync(),
    startState: { isPending: start.isPending, error: start.error },
    confirmEstimate: (input: EstimateInput) => estimate.mutateAsync(input),
    estimateState: { isPending: estimate.isPending, error: estimate.error },
  };
}
