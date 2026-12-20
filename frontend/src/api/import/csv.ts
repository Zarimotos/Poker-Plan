import { z } from "zod";
import { http } from "../client/http";
import { ApiError } from "../client/error";
import { taskFields } from "../sessions/workflow";

export const columnRoles = [
  "TASK_ID",
  "TITLE",
  "FINAL_SP_TARGET",
  "DESCRIPTION",
  "YOUTRACK_URL",
  "PRIORITY",
  "NOTES",
  "TAGS",
  "ATTRIBUTE",
] as const;
export const requiredColumnRoles = [
  "TASK_ID",
  "TITLE",
  "FINAL_SP_TARGET",
] as const;
export type ColumnRole = (typeof columnRoles)[number];
export type ColumnMapping = {
  columnIndex: number;
  role: ColumnRole;
  attributeName?: string;
};

const count = z.number().int().nonnegative();
export const csvUploadSchema = z.object({
  previewId: z.uuid(),
  columns: z.array(z.object({ index: count, name: z.string() })),
  totalRows: count,
  fileName: z.string().optional(),
  delimiter: z.string().length(1).optional(),
});
const rowError = z.object({
  field: z.string(),
  message: z.string(),
  sourceColumn: z.string().nullish(),
  columnIndex: count.nullish(),
});
const previewSchema = z.object({
  previewId: z.uuid(),
  totalRows: count,
  validTasks: count,
  invalidRows: count,
  warning: z.string(),
  tasks: z.array(
    z.object({
      ...taskFields,
      rowNumber: count,
      isValid: z.boolean(),
      errors: z.array(rowError),
    }),
  ),
});
const draftSchema = csvUploadSchema
  .extend({
    fileName: z.string(),
    delimiter: z.string().length(1),
    mapping: z
      .array(
        z.object({
          columnIndex: count,
          role: z.enum(columnRoles),
          attributeName: z
            .string()
            .nullish()
            .transform((name) => name ?? undefined),
        }),
      )
      .nullable(),
    preview: previewSchema.nullable(),
  })
  .refine(
    (draft) => !draft.preview || draft.preview.previewId === draft.previewId,
  );

export type ServerCsvDraft = z.infer<typeof draftSchema>;
const confirmSchema = z.object({
  importedCount: count,
  alreadyImported: z.boolean().optional(),
});

export type CsvUpload = z.infer<typeof csvUploadSchema>;
export type CsvPreview = z.infer<typeof previewSchema>;
export type CsvImportResult = z.infer<typeof confirmSchema>;

const timeoutMs = Number(import.meta.env.VITE_CSV_TIMEOUT_MS || 45_000);

export const csvApi = {
  async read(
    token: string,
    id: string,
    signal?: AbortSignal,
  ): Promise<ServerCsvDraft | null> {
    try {
      return await http.request(`/sessions/${id}/csv/preview`, {
        token,
        signal,
        schema: draftSchema,
        timeoutMs,
      });
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 404 &&
        error.code === "CSV_DRAFT_NOT_FOUND"
      )
        return null;
      throw error;
    }
  },
  upload(token: string, id: string, file: File) {
    const body = new FormData();
    body.append("file", file);
    return http.request(`/sessions/${id}/csv/preview`, {
      method: "POST",
      token,
      body,
      timeoutMs,
      schema: csvUploadSchema,
    });
  },
  validate(
    token: string,
    id: string,
    previewId: string,
    mapping: ColumnMapping[],
  ) {
    return http.request(`/sessions/${id}/csv/preview`, {
      method: "PUT",
      token,
      body: { previewId, mapping },
      timeoutMs,
      schema: previewSchema,
    });
  },
  confirm(token: string, id: string, previewId: string) {
    return http.request(`/sessions/${id}/csv/import`, {
      method: "POST",
      token,
      body: { previewId },
      timeoutMs,
      schema: confirmSchema,
    });
  },
  cancel(token: string, id: string, previewId: string) {
    return http.request(`/sessions/${id}/csv/preview/${previewId}`, {
      method: "DELETE",
      token,
      timeoutMs,
    });
  },
};
