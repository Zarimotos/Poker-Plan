import { Link, Outlet, useLocation, useNavigation } from "react-router";
import type { RouteObject } from "react-router";
import { CreateSessionPage, HostSessionPage } from "../pages/session-pages";
import {
  HomePage,
  JoinPage,
  LoginPage,
  RegisterPage,
} from "../pages/entry-pages";
import { paths } from "./paths";
import { RequireHost } from "./protected-route";
import { useAuth } from "../hooks/auth/useAuth";

function RootLayout() {
  const navigation = useNavigation();
  const location = useLocation();
  const auth = useAuth();
  const isHomePage = location.pathname === paths.home;

  return (
    <>
      <header className="app-header">
        <div className="app-header__inner">
          <Link to={paths.home} className="app-brand">
            <img src="/logo.svg" alt="Planning Poker" width={28} height={28} />
            <span>Planning Poker</span>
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
            {auth.status === "authenticated" && auth.user ? (
              <>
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
                {location.pathname !== paths.newSession && (
                  <Link
                    to={paths.newSession}
                    state={isHomePage ? { appReturnTo: paths.home } : undefined}
                    className="btn btn--primary"
                    style={{ fontSize: "0.875rem" }}
                  >
                    Создать сессию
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
                element: <HostSessionPage view="estimate" />,
              },
              { path: "summary", element: <HostSessionPage view="summary" /> },
            ],
          },
        ],
      },
      { path: "*", element: <RouteProblem missing /> },
    ],
  },
];
