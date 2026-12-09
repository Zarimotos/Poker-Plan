import { sessionIdSchema } from "../../api/sessions/sessions";

const prefix = "planning-poker.last-session.v1:";
const fallback = new Map<string, string | null>();
const listeners = new Set<() => void>();

export function readLastSession(hostId: string): string | null {
  if (fallback.has(hostId)) return fallback.get(hostId) ?? null;
  try {
    const raw = localStorage.getItem(prefix + hostId);
    return sessionIdSchema.safeParse(raw).data ?? null;
  } catch {
    return null;
  }
}

export function writeLastSession(hostId: string, id: string | null) {
  if (id === readLastSession(hostId)) return;
  try {
    if (id) localStorage.setItem(prefix + hostId, id);
    else localStorage.removeItem(prefix + hostId);
    fallback.delete(hostId);
  } catch {
    fallback.set(hostId, id);
  }
  for (const listener of listeners) listener();
}

export function subscribeToLastSession(listener: () => void) {
  const onStorage = ({ key }: StorageEvent) => {
    if (key === null || key.startsWith(prefix)) listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}
