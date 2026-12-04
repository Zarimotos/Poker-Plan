import { sessionIdSchema } from "../api/sessions/sessions";
import type { Session, SessionFilter } from "../api/sessions/sessions";

const appOrigin = "https://planning-poker.invalid";

export const paths = {
  home: "/",
  login: "/login",
  register: "/register",
  join: "/join",
  t1: "/t1",
  t1Login: "/t1/login",
  t1Register: "/t1/register",
  sessionList: "/sessions",
  participant: (id: string) => `/rooms/${encodeURIComponent(id)}`,
  newSession: "/sessions/new",
  session: (sessionId: string) => `/sessions/${encodeURIComponent(sessionId)}`,
  estimate: (sessionId: string) =>
    `/sessions/${encodeURIComponent(sessionId)}/estimate`,
  summary: (sessionId: string) =>
    `/sessions/${encodeURIComponent(sessionId)}/summary`,
};

export function safeHostReturnTo(value: string | null): string {
  if (!value?.startsWith("/") || value.startsWith("//") || value.includes("\\"))
    return paths.newSession;
  try {
    const url = new URL(value, appOrigin);
    const pathname = url.pathname
      .replace(/\/+$/, "")
      .replace(/^\/t1(?=\/sessions\/)/i, "");
    const match = /^\/sessions\/([^/]+)(?:\/(estimate|summary))?$/.exec(
      pathname,
    );
    if (
      url.origin === appOrigin &&
      (pathname === paths.sessionList ||
        pathname === paths.newSession ||
        (match && sessionIdSchema.safeParse(match[1]).success))
    ) {
      return `${pathname}${url.search}${url.hash}`;
    }
  } catch {
    // A malformed return URL falls back to the session form.
  }
  return paths.newSession;
}

export function hostSessionPath(session: Pick<Session, "id" | "status">) {
  if (session.status === "COMPLETED") return paths.summary(session.id);
  if (session.status === "IN_PROGRESS") return paths.estimate(session.id);
  return paths.session(session.id);
}

export function readSessionFilter(search: string): SessionFilter {
  const status = new URLSearchParams(search).get("status");
  return status === "active" || status === "completed" ? status : "all";
}

export function sessionFilterSearch(filter: SessionFilter) {
  return filter === "all" ? "" : `?status=${filter}`;
}

export function authPath(
  path:
    | typeof paths.login
    | typeof paths.register
    | typeof paths.t1Login
    | typeof paths.t1Register,
  returnTo: string,
) {
  return `${path}?${new URLSearchParams({ returnTo: safeHostReturnTo(returnTo) })}`;
}
