import {
  Link,
  Navigate,
  Outlet,
  useLocation,
  useNavigation,
  useSearchParams,
} from "react-router";
import type { RouteObject } from "react-router";
import { CreateSessionPage, HostSessionPage } from "../pages/session-pages";
import { HomePage, LoginPage, RegisterPage } from "../pages/entry-pages";
import { authPath, paths } from "./paths";
import { RequireHost } from "./protected-route";
import { useAuth } from "../hooks/auth/useAuth";
import { TechnicalHome } from "../technical/entry";
import { JoinPage } from "../pages/join-page";
import { TechnicalRoom } from "../technical/room";
import { TechnicalSessions } from "../technical/sessions";
import "../technical/technical.css";

function RootLayout() {
  const navigation = useNavigation();
  const location = useLocation();
  const auth = useAuth();
  const isHomePage = location.pathname === paths.home;
  const isGuest = /^\/(?:join|rooms)(?:\/|$)/i.test(location.pathname);

  return (
    <>
      <header className="app-header">
        <div className="app-header__inner">
          <Link to={paths.home} className="app-brand">
            <img
              src="/logo.svg"
              alt="Planning Poker AI"
              width={28}
              height={28}
            />
            <span>
              Planning Poker <span className="app-brand__ai">AI</span>
            </span>
          </Link>

          {isHomePage && (
            <nav className="app-nav">
              <a href="#how-it-works">Как это работает</a>
              <a href="#history-hints">Подсказки из истории</a>
              <a href="#discussion">Обсуждение</a>
            </nav>
          )}

          <div
            style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}
          >
            {isGuest ? null : auth.status === "authenticated" && auth.user ? (
              <>
                <Link to={paths.sessionList} className="btn btn--ghost">
                  Сессии
                </Link>
                <span
                  style={{
                    fontSize: "0.875rem",
                    color: "var(--text-secondary)",
                  }}
                >
                  {auth.user.displayName}
                </span>
                <button
                  type="button"
                  onClick={auth.logout}
                  className="btn btn--ghost"
                  style={{ fontSize: "0.875rem" }}
                >
                  Выйти
                </button>
              </>
            ) : (
              <>
                {location.pathname !== paths.join && (
                  <Link
                    to={paths.join}
                    className="btn btn--ghost"
                    style={{ fontSize: "0.875rem" }}
                  >
                    Войти по коду
                  </Link>
                )}
                {location.pathname !== paths.login &&
                  location.pathname !== paths.register && (
                    <Link
                      to={authPath(paths.login, paths.sessionList)}
                      className="btn btn--primary"
                      style={{ fontSize: "0.875rem" }}
                    >
                      Вход ведущего
                    </Link>
                  )}
              </>
            )}
          </div>
        </div>
      </header>

      {navigation.state === "loading" && (
        <div className="page-container">
          <p role="status">Загрузка…</p>
        </div>
      )}
      <Outlet />
    </>
  );
}

function LegacyAuth({ register = false }: { register?: boolean }) {
  const [params] = useSearchParams();
  return (
    <Navigate
      replace
      to={authPath(
        register ? paths.register : paths.login,
        params.get("returnTo") ?? paths.sessionList,
      )}
    />
  );
}

function RouteProblem({ missing = false }: { missing?: boolean }) {
  return (
    <main className="page-container page-container--narrow">
      <div className="card" style={{ textAlign: "center" }}>
        <h1 className="page-title">
          {missing ? "Страница не найдена" : "Не удалось открыть страницу"}
        </h1>
        <p className="page-subtitle">
          Проверьте адрес страницы или вернитесь на стартовый экран.
        </p>
        <Link to={paths.home} className="btn btn--primary">
          На главную
        </Link>
      </div>
    </main>
  );
}

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RouteProblem />,
    children: [
      { index: true, element: <HomePage /> },
      { path: paths.login, element: <LoginPage /> },
      { path: paths.register, element: <RegisterPage /> },
      { path: "/join/:inviteCode?", element: <JoinPage /> },
      {
        element: <RequireHost />,
        children: [
          { path: paths.newSession, element: <CreateSessionPage /> },
          {
            path: "/sessions/:sessionId",
            children: [
              { index: true, element: <HostSessionPage /> },
              {
                path: "estimate",
                element: <TechnicalRoom />,
              },
              { path: "summary", element: <TechnicalRoom initialSummary /> },
            ],
          },
        ],
      },
      {
        path: paths.sessionList,
        element: <RequireHost />,
        children: [{ index: true, element: <TechnicalSessions /> }],
      },
      { path: paths.t1, element: <TechnicalHome /> },
      { path: paths.t1Login, element: <LegacyAuth /> },
      {
        path: paths.t1Register,
        element: <LegacyAuth register />,
      },
      {
        path: "/rooms/:sessionId",
        element: <TechnicalRoom role="PARTICIPANT" />,
      },
      {
        path: "/t1/sessions/:sessionId",
        element: <RequireHost />,
        children: [{ index: true, element: <TechnicalRoom /> }],
      },
      { path: "*", element: <RouteProblem missing /> },
    ],
  },
];
