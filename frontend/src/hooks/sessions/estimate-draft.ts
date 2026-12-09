import { z } from "zod";

const schema = z.object({
  taskId: z.uuid(),
  storyPoints: z.number(),
  submitted: z.boolean(),
});
type EstimateDraft = z.infer<typeof schema>;
const fallback = new Map<string, string | null>();
const listeners = new Set<() => void>();

export function estimateDraftKey(hostId: string, sessionId: string) {
  return `planning-poker.host-estimate.v1.${hostId}.${sessionId}`;
}

export function subscribeToEstimateDraft(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readEstimateDraft(key: string): string | null {
  if (fallback.has(key)) return fallback.get(key) ?? null;
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function parseEstimateDraft(raw: string | null): EstimateDraft | null {
  if (!raw) return null;
  try {
    const result = schema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function writeEstimateDraft(key: string, draft: EstimateDraft | null) {
  const raw = draft ? JSON.stringify(draft) : null;
  try {
    if (raw) sessionStorage.setItem(key, raw);
    else sessionStorage.removeItem(key);
    fallback.delete(key);
  } catch {
    fallback.set(key, raw);
  }
  for (const listener of listeners) listener();
}
