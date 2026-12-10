import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useSearchParams } from "react-router";
import { authPath, paths, safeHostReturnTo } from "../../app/paths";
import { HostProfileRecovery } from "../../app/protected-route";
import { useAppReturn } from "../../app/useAppReturn";
import { useAuth } from "../../hooks/auth/useAuth";
import type { RegisterInput } from "../../hooks/auth/useAuth";

export function RegisterPage() {
  const auth = useAuth();
  const { register, handleSubmit } = useForm<RegisterInput>();
  const [params] = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const returnTo = safeHostReturnTo(params.get("returnTo"));
  const returnToLogin = useAppReturn(authPath(paths.login, returnTo));

  if (auth.status === "checking" || auth.status === "unavailable")
    return <HostProfileRecovery />;
  if (auth.status === "authenticated")
    return <Navigate replace to={returnTo} />;

  const submit = handleSubmit(async (values) => {
    try {
      await auth.register(values);
      void returnToLogin.go();
    } catch {
      // The hook exposes the error for the form.
    }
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
          <span className="badge badge--primary">Регистрация Host</span>
        </div>

        <h1 className="page-title">Регистрация ведущего</h1>
        <p className="page-subtitle">
          Аккаунт нужен только ведущему сессии. Участники подключаются по коду
          без регистрации.
        </p>

        <form onSubmit={(event) => void submit(event)}>
          <fieldset
            className="form-fieldset"
            disabled={auth.registerState.isPending}
          >
            <label className="form-field">
              Имя
              <input
                className="form-input"
                autoComplete="name"
                placeholder="Орлова Мария"
                aria-invalid={Boolean(auth.registerState.error)}
                required
                maxLength={100}
                {...register("displayName")}
              />
              <span className="form-hint">
                Так ваше имя отобразится для участников в лобби
              </span>
            </label>
            <label className="form-field">
              Электронная почта
              <input
                className="form-input"
                type="email"
                autoComplete="email"
                placeholder="host@company.ru"
                aria-invalid={Boolean(auth.registerState.error)}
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
                  autoComplete="new-password"
                  placeholder="Минимум 8 символов"
                  aria-invalid={Boolean(auth.registerState.error)}
                  required
                  minLength={8}
                  maxLength={128}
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
              {auth.registerState.isPending
                ? "Создаём аккаунт"
                : "Зарегистрироваться"}
            </button>
          </fieldset>
        </form>

        {auth.registerState.error && (
          <p role="alert" className="alert alert--error">
            {auth.registerState.error.message}
          </p>
        )}

        <div className="auth-footer">
          Уже есть аккаунт? <Link {...returnToLogin.linkProps}>Войти</Link>
        </div>
      </div>
    </main>
  );
}
