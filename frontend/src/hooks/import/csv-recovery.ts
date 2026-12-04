import { z } from "zod";
import { columnRoles, csvUploadSchema } from "../../api/import/csv";

const checkpointSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("restart") }),
  z.object({
    kind: z.enum(["mapping", "revalidate", "confirm"]),
    file: csvUploadSchema,
    mapping: z.array(
      z.object({
        columnIndex: z.number().int().nonnegative(),
        role: z.enum(columnRoles),
        attributeName: z.string().optional(),
      }),
    ),
  }),
]);

export type CsvCheckpoint = z.infer<typeof checkpointSchema>;

const storageKey = (hostId: string, sessionId: string) =>
  `planning-poker.csv-recovery.v1:${hostId}:${sessionId}`;

export function readCsvCheckpoint(hostId: string, sessionId: string) {
  try {
    const raw = sessionStorage.getItem(storageKey(hostId, sessionId));
    return raw ? checkpointSchema.safeParse(JSON.parse(raw)).data : undefined;
  } catch {
    return undefined;
  }
}

export function writeCsvCheckpoint(
  hostId: string,
  sessionId: string,
  checkpoint: CsvCheckpoint | null,
) {
  try {
    const key = storageKey(hostId, sessionId);
    if (checkpoint) sessionStorage.setItem(key, JSON.stringify(checkpoint));
    else sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
