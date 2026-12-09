import { workflowApi } from "../../api/sessions/workflow";
import { useSessionResource, useSessionScope } from "./useSessionScope";

export type { SessionTask, TaskQueue } from "../../api/sessions/workflow";

export function useTaskQueue(sessionId: string | undefined) {
  const scope = useSessionScope(sessionId);
  const { data, error, isStale, isLoading, isRefreshing, refresh } =
    useSessionResource(scope, "queue", workflowApi.queue);
  return { data, error, isStale, isLoading, isRefreshing, refresh };
}
