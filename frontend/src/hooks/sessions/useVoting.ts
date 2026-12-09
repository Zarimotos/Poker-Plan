import { useMutation } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { ApiError, isTemporaryFailure } from "../../api/client/error";
import { workflowApi } from "../../api/sessions/workflow";
import type {
  EstimateInput,
  EstimateResult,
} from "../../api/sessions/workflow";
import type { Session } from "../../api/sessions/sessions";
import {
  estimateDraftKey,
  parseEstimateDraft,
  readEstimateDraft,
  subscribeToEstimateDraft,
  writeEstimateDraft,
} from "./estimate-draft";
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
  const draftKey =
    scope.hostId && scope.id ? estimateDraftKey(scope.hostId, scope.id) : null;
  const rawDraft = useSyncExternalStore(subscribeToEstimateDraft, () =>
    draftKey ? readEstimateDraft(draftKey) : null,
  );
  const stored = parseEstimateDraft(rawDraft);
  const task = current.data?.state === "ready" ? current.data : undefined;
  const activeDraft =
    task &&
    stored?.taskId === task.task.id &&
    task.storyPointScale.includes(stored.storyPoints)
      ? stored
      : null;
  const draftObsolete =
    (!session.error && session.data?.status === "COMPLETED") ||
    (!current.error &&
      (current.data?.state === "finished" || (!!task && !activeDraft)));
  useEffect(() => {
    if (
      draftKey &&
      rawDraft &&
      draftObsolete &&
      readEstimateDraft(draftKey) === rawDraft
    ) {
      writeEstimateDraft(draftKey, null);
    }
  }, [draftKey, draftObsolete, rawDraft]);
  const start = useMutation<Session, ApiError, void>({
    mutationKey: [...scope.key, "start"],
    mutationFn: async () => {
      try {
        return await scope.command(
          (token, id, snapshot) => {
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
          },
          (result) => {
            scope.updateSession(result);
            void scope.refreshRelated(affected, false);
          },
        );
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
        return await scope.command(
          (token, id, snapshot) => {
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
            const saved = draftKey
              ? parseEstimateDraft(readEstimateDraft(draftKey))
              : null;
            if (
              saved?.taskId === input.taskId &&
              saved.submitted &&
              saved.storyPoints !== input.storyPoints
            ) {
              throw new ApiError(
                "client",
                "ESTIMATE_RETRY_REQUIRED",
                `Повторите исходную оценку ${saved.storyPoints} SP.`,
              );
            }
            if (draftKey)
              writeEstimateDraft(draftKey, { ...input, submitted: true });
            return workflowApi.estimate(token, id, input);
          },
          () => {
            if (
              draftKey &&
              parseEstimateDraft(readEstimateDraft(draftKey))?.taskId ===
                input.taskId
            ) {
              writeEstimateDraft(draftKey, null);
            }
            void scope.refreshRelated(affected);
          },
        );
      } catch (error) {
        if (
          isTemporaryFailure(error) ||
          (error instanceof ApiError &&
            (error.kind === "invalid-response" ||
              error.status === 409 ||
              error.code === "TASK_NOT_FOUND" ||
              (error.code === "INVALID_STORY_POINTS" && error.status === 400)))
        ) {
          void scope.refreshRelated(affected);
        }
        throw error;
      }
    },
  });

  const canEstimate = !!task && !current.error && !current.isRefreshing;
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
    canEstimate,
    selectedStoryPoints: activeDraft?.storyPoints ?? null,
    retryStoryPoints: activeDraft?.submitted
      ? activeDraft.storyPoints
      : undefined,
    selectStoryPoints(storyPoints: number | null) {
      if (!draftKey || !task || !canEstimate || estimate.isPending) return;
      const saved = parseEstimateDraft(readEstimateDraft(draftKey));
      if (saved?.taskId === task.task.id && saved.submitted) return;
      if (storyPoints !== null && !task.storyPointScale.includes(storyPoints))
        return;
      writeEstimateDraft(
        draftKey,
        storyPoints === null
          ? null
          : {
              taskId: task.task.id,
              storyPoints,
              submitted: false,
            },
      );
    },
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
