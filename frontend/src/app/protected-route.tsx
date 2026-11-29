import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "../hooks/auth/useAuth";
import { authPath, paths } from "./paths";

export function RequireHost() {
  const auth = useAuth();
  const location = useLocation();

  if (auth.status === "checking") return <p role="status">Проверяем вход…</p>;
  if (auth.status === "unavailable") {
    return (
      <main>
        <h1>Профиль временно недоступен</h1>
        <p role="alert">{auth.profileError?.message}</p>
        <button onClick={() => void auth.refreshProfile()}>Повторить</button>
        <button onClick={auth.logout}>Выйти</button>
      </main>
    );
  }
  if (auth.status === "anonymous") {
    const returnTo = location.pathname + location.search + location.hash;
    return <Navigate replace to={authPath(paths.login, returnTo)} />;
  }
  return <Outlet />;
}
