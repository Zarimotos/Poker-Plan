import { z } from "zod";
import { ApiError } from "../client/error";
import { http } from "../client/http";

const count = z.number().int().nonnegative();
const reportSchema = z.object({
  version: count.optional(),
  revision: count.optional(),
  fileName: z.string(),
  totalRows: count,
  acceptedRows: count,
  rejectedRows: count,
  errors: z.array(
    z.object({
      rowNumber: count,
      field: z.string(),
      code: z.string(),
      message: z.string(),
    }),
  ),
});
const similarSchema = z.object({
  taskId: z.uuid(),
  revision: count,
  historyVersion: count,
  historyRevision: count,
  errorCode: z.string().nullable(),
  resultState: z.enum(["ready", "unavailable", "empty", "updating", "error"]),
  status: z.enum(["unavailable", "ready"]),
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string().nullable(),
      storyPoints: z.number(),
      url: z.string().nullable(),
    }),
  ),
});
export type HistoryReport = z.infer<typeof reportSchema>;

export function rejectedHistoryReport(error: unknown) {
  if (!(
    error instanceof ApiError &&
    error.status === 422 &&
    error.code === "HISTORY_NO_VALID_ROWS"
  ))
    return undefined;
  const result = z.object({ report: reportSchema }).safeParse(error.details);
  return result.data?.report;
}

export const historyApi = {
  async read(token: string, id: string, signal: AbortSignal) {
    try {
      return await http.request(`/sessions/${id}/history`, {
        token,
        signal,
        schema: reportSchema,
      });
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.code === "HISTORY_NOT_FOUND" &&
        error.status === 404
      )
        return null;
      throw error;
    }
  },
  replace(token: string, id: string, file: File, version?: number) {
    const body = new FormData();
    body.set("file", file);
    return http.request(
      `/sessions/${id}/history${version === undefined ? "" : "?expectedVersion=" + version}`,
      {
        token,
        method: "PUT",
        body,
        schema: reportSchema,
        timeoutMs: Number(import.meta.env.VITE_CSV_TIMEOUT_MS || 45_000),
      },
    );
  },
  remove(token: string, id: string, version?: number) {
    return http.request(
      `/sessions/${id}/history${version === undefined ? "" : "?expectedVersion=" + version}`,
      { token, method: "DELETE" },
    );
  },
  similar(
    token: string,
    id: string,
    task: string,
    signal: AbortSignal,
    version: number,
  ) {
    return http.request(
      `/sessions/${id}/tasks/${task}/similar?limit=5&historyVersion=${version}`,
      {
        token,
        signal,
        schema: similarSchema,
      },
    );
  },
};
