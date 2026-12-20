import { z } from "zod";
import { ApiError } from "../client/error";
import { http } from "../client/http";
import { sessionSchema, sessionStatusSchema } from "./sessions";

const count = z.number().int().nonnegative();
export const taskFields = {
  externalId: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  youtrackUrl: z.string().nullable(),
  priority: z.string().nullable(),
  notes: z.string().nullable(),
  tags: z.array(z.string()),
  attributes: z.record(z.string(), z.string()),
};
export const taskSchema = z.object({
  ...taskFields,
  id: z.uuid(),
  sessionId: z.uuid(),
  finalStoryPoints: z.number().nullable(),
  status: z.enum(["PENDING", "ESTIMATING", "ESTIMATED"]),
  position: z.number().int().positive(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
const queueSchema = z.object({ totalTasks: count, tasks: z.array(taskSchema) });
const currentSchema = z.object({
  task: taskSchema,
  progress: z.object({ current: count, total: count }),
  storyPointScale: z.array(z.number()),
});
const estimateSchema = z.object({
  task: taskSchema,
  nextTaskId: z.uuid().nullable(),
  hasNextTask: z.boolean(),
});
const summarySchema = z.object({
  sessionId: z.uuid(),
  sessionName: z.string(),
  status: sessionStatusSchema,
  totalTasks: count,
  estimatedTasks: count,
  totalStoryPoints: z.number(),
  agreement: z.number().nullable(),
  averageVotingTime: z.number().nullable(),
  tasks: z.array(taskSchema),
});

export type SessionTask = z.infer<typeof taskSchema>;
export type TaskQueue = z.infer<typeof queueSchema>;
export type CurrentTask =
  ({ state: "ready" } & z.infer<typeof currentSchema>) | { state: "finished" };
export type EstimateInput = { taskId: string; storyPoints: number };
export type EstimateResult = z.infer<typeof estimateSchema>;
export type SessionSummary = z.infer<typeof summarySchema>;

export const workflowApi = {
  queue(token: string, id: string, signal: AbortSignal) {
    return http.request(`/sessions/${id}/tasks`, {
      token,
      signal,
      schema: queueSchema,
    });
  },
  async current(
    token: string,
    id: string,
    signal: AbortSignal,
  ): Promise<CurrentTask> {
    try {
      const result = await http.request(`/sessions/${id}/tasks/current`, {
        token,
        signal,
        schema: currentSchema,
      });
      return { state: "ready", ...result };
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 404 &&
        error.code === "NO_PENDING_TASKS"
      ) {
        return { state: "finished" };
      }
      throw error;
    }
  },
  start(token: string, id: string) {
    return http.request(`/sessions/${id}/start`, {
      method: "POST",
      token,
      schema: sessionSchema,
    });
  },
  estimate(token: string, id: string, { taskId, storyPoints }: EstimateInput) {
    return http.request(`/sessions/${id}/tasks/${taskId}/estimate`, {
      method: "POST",
      token,
      body: { storyPoints },
      schema: estimateSchema,
    });
  },
  summary(token: string, id: string, signal: AbortSignal) {
    return http.request(`/sessions/${id}/summary`, {
      token,
      signal,
      schema: summarySchema,
    });
  },
  complete(token: string, id: string) {
    return http.request(`/sessions/${id}/complete`, {
      method: "POST",
      token,
      schema: sessionSchema,
    });
  },
};
