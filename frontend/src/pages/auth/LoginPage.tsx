import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation, useSearchParams } from "react-router";
import { authPath, paths, safeHostReturnTo } from "../../app/paths";
import { HostProfileRecovery } from "../../app/protected-route";
import { useAuth } from "../../hooks/auth/useAuth";
import type { LoginInput } from "../../hooks/auth/useAuth";

export function LoginPage() {
  const auth = useAuth();
  const { state } = useLocation();
  const { register, handleSubmit } = useForm<LoginInput>();
  const [params] = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const returnTo = safeHostReturnTo(params.get("returnTo"));

  if (auth.status === "checking" || auth.status === "unavailable")
    return <HostProfileRecovery />;
  if (auth.status === "authenticated")
    return <Navigate replace to={returnTo} state={state} />;

  const submit = handleSubmit(async (values) => {
    await auth.login(values).catch(() => {});
  });

  return (
    <main className="page-container page-container--narrow">
      <div className="card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            marginBottom: "1rem",
          }}
        >
          <img src="/logo.svg" alt="" width={24} height={24} />
          <span className="badge badge--primary">Кабинет ведущего</span>
        </div>

        <h1 className="page-title">Вход ведущего</h1>
        <p className="page-subtitle">
          Войдите в аккаунт, чтобы создать сессию, загрузить задачи и провести
          оценку.
        </p>

        <form onSubmit={(event) => void submit(event)}>
          <fieldset
            className="form-fieldset"
            disabled={auth.loginState.isPending}
          >
            <label className="form-field">
              Электронная почта
              <input
                className="form-input"
                type="email"
                autoComplete="email"
                placeholder="host@company.ru"
                aria-invalid={Boolean(auth.loginState.error)}
                required
                {...register("email")}
              />
            </label>
            <label className="form-field">
              Пароль
              <div className="password-wrap">
                <input
                  className="form-input"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Введите пароль"
                  aria-invalid={Boolean(auth.loginState.error)}
                  required
                  {...register("password")}
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? "Скрыть" : "Показать"}
                </button>
              </div>
            </label>
            <button
              type="submit"
              className="btn btn--primary btn--full"
              style={{ marginTop: "0.25rem" }}
            >
              {auth.loginState.isPending ? "Входим…" : "Войти"}
            </button>
          </fieldset>
        </form>

        {auth.loginState.error && (
          <p role="alert" className="alert alert--error">
            {auth.loginState.error.message}
          </p>
        )}

        <div className="auth-footer">
          Ещё нет аккаунта ведущего?{" "}
          <Link
            to={authPath(paths.register, returnTo)}
            state={{ appReturnTo: authPath(paths.login, returnTo) }}
          >
            Зарегистрироваться
          </Link>
        </div>
      </div>
    </main>
  );
}
