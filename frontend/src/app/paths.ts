import { sessionIdSchema } from "../api/sessions/sessions";
import type { Session } from "../api/sessions/sessions";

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
  t1Room: (id: string) => `/t1/sessions/${encodeURIComponent(id)}`,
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
    const match =
      /^\/(?:t1\/)?sessions\/([^/]+)(?:\/(estimate|summary))?\/?$/i.exec(
        url.pathname,
      );
    if (
      url.origin === appOrigin &&
      (url.pathname === paths.sessionList ||
        (match &&
          ((sessionIdSchema.safeParse(match[1]).success &&
            (!url.pathname.toLowerCase().startsWith("/t1/") || !match[2])) ||
            url.pathname === paths.newSession)))
    ) {
      return `${url.pathname}${url.search}${url.hash}`;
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
