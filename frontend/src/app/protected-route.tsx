import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "../hooks/auth/useAuth";
import { authPath, paths } from "./paths";

export function HostProfileRecovery() {
  const auth = useAuth();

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
  return null;
}

export function RequireHost() {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status === "checking" || auth.status === "unavailable")
    return <HostProfileRecovery />;
  if (auth.status === "anonymous") {
    const returnTo = location.pathname + location.search + location.hash;
    return (
      <Navigate
        replace
        to={authPath(
          location.pathname.startsWith("/t1/") ||
            location.pathname === paths.sessionList
            ? paths.t1Login
            : paths.login,
          returnTo,
        )}
        state={location.state}
      />
    );
  }
  return <Outlet />;
}
