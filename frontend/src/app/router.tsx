import { Link, Outlet, useNavigation } from "react-router";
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

function RootLayout() {
  const navigation = useNavigation();
  return (
    <>
      <header>
        <Link to={paths.home}>Planning Poker</Link>
      </header>
      {navigation.state === "loading" && <p role="status">Загрузка…</p>}
      <Outlet />
    </>
  );
}

function RouteProblem({ missing = false }: { missing?: boolean }) {
  return (
    <main>
      <h1>{missing ? "Страница не найдена" : "Не удалось открыть страницу"}</h1>
      <Link to={paths.home}>На главную</Link>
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
