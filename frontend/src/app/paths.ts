const appOrigin = "https://planning-poker.invalid";

export const paths = {
  home: "/",
  login: "/login",
  register: "/register",
  join: "/join",
  newSession: "/sessions/new",
  session: (sessionId: string) => `/sessions/${encodeURIComponent(sessionId)}`,
  estimate: (sessionId: string) =>
    `/sessions/${encodeURIComponent(sessionId)}/estimate`,
  summary: (sessionId: string) =>
    `/sessions/${encodeURIComponent(sessionId)}/summary`,
};

export function safeHostReturnTo(value: string | null): string {
  if (!value?.startsWith("/")) return paths.newSession;
  try {
    const url = new URL(value, appOrigin);
    if (url.origin === appOrigin && url.pathname.startsWith("/sessions/")) {
      return `${url.pathname}${url.search}${url.hash}`;
    }
  } catch {
    // A malformed return URL falls back to the session form.
  }
  return paths.newSession;
}

export function authPath(
  path: typeof paths.login | typeof paths.register,
  returnTo: string,
) {
  return `${path}?${new URLSearchParams({ returnTo: safeHostReturnTo(returnTo) })}`;
}
