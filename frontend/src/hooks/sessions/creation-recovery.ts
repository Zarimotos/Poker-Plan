import { z } from "zod";
import { sessionNameSchema } from "../../api/sessions/sessions";

const schema = z.object({
  hostId: z.uuid(),
  name: sessionNameSchema,
  key: z.uuid(),
});
export type CreationOperation = z.infer<typeof schema>;

const memoryFallback = new Map<string, string | null>();
const inFlight = new Set<string>();
const listeners = new Set<() => void>();
const storageKey = (hostId: string) =>
  `planning-poker.host-creation.v1.${hostId}`;

export function subscribeToCreation(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify() {
  for (const listener of listeners) listener();
}

export function readCreation(hostId: string): string | null {
  if (memoryFallback.has(hostId)) return memoryFallback.get(hostId) ?? null;
  try {
    return sessionStorage.getItem(storageKey(hostId));
  } catch {
    return null;
  }
}

export function parseCreation(
  raw: string | null,
  hostId: string,
): CreationOperation | null {
  if (!raw) return null;
  try {
    const result = schema.safeParse(JSON.parse(raw));
    return result.success && result.data.hostId === hostId ? result.data : null;
  } catch {
    return null;
  }
}

export function writeCreation(
  hostId: string,
  operation: CreationOperation | null,
) {
  const raw = operation ? JSON.stringify(operation) : null;
  try {
    if (raw) sessionStorage.setItem(storageKey(hostId), raw);
    else sessionStorage.removeItem(storageKey(hostId));
    memoryFallback.delete(hostId);
  } catch {
    memoryFallback.set(hostId, raw);
  }
  notify();
}

export function isCreating(hostId: string) {
  return inFlight.has(hostId);
}

export function setCreating(hostId: string, pending: boolean) {
  if (pending) inFlight.add(hostId);
  else inFlight.delete(hostId);
  notify();
}
