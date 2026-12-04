import { z } from "zod";
import { http } from "../client/http";

export const sessionIdSchema = z.uuid();
export const sessionNameSchema = z.string().trim().min(1).max(100);

export const sessionStatusSchema = z.enum([
  "CREATED",
  "TASKS_IMPORTED",
  "IN_PROGRESS",
  "COMPLETED",
]);

export const sessionSchema = z.object({
  id: sessionIdSchema,
  name: z.string(),
  hostName: z.string(),
  ownerId: z.uuid().nullable(),
  status: sessionStatusSchema,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});

export type Session = z.infer<typeof sessionSchema>;
export type SessionStatus = z.infer<typeof sessionStatusSchema>;

export type SessionFilter = "all" | "active" | "completed";
const listSchema = z.object({
  items: z.array(
    sessionSchema
      .pick({
        id: true,
        name: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      })
      .extend({
        totalTasks: z.number().int().nonnegative(),
        estimatedTasks: z.number().int().nonnegative(),
      }),
  ),
  nextCursor: z.string().nullable(),
});

export const sessionsApi = {
  list(
    token: string,
    status: SessionFilter,
    cursor: string | null,
    signal: AbortSignal,
  ) {
    const params = new URLSearchParams({ status, limit: "25" });
    if (cursor) params.set("cursor", cursor);
    return http.request(`/sessions?${params}`, {
      token,
      signal,
      schema: listSchema,
    });
  },
  create(token: string, name: string, key: string) {
    return http.request("/sessions", {
      method: "POST",
      token,
      body: { name },
      headers: { "Idempotency-Key": key },
      schema: sessionSchema,
    });
  },
  get(token: string, id: string, signal: AbortSignal) {
    return http.request(`/sessions/${id}`, {
      token,
      signal,
      schema: sessionSchema,
    });
  },
};
