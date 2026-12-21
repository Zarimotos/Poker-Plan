import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation } from "react-router";
import { paths, safeHostReturnTo } from "../app/paths";
import { useAppReturn } from "../app/useAppReturn";
import { useAuth } from "../hooks/auth/useAuth";
import { useCreateSession } from "../hooks/sessions/useCreateSession";

export function CreateSessionPage() {
  const auth = useAuth();
  const { state, search } = useLocation();
  const requestedBack = safeHostReturnTo(
    typeof state?.appReturnTo === "string" ? state.appReturnTo : null,
  );
  const back = useAppReturn(
    requestedBack === paths.newSession ? paths.home : requestedBack,
  );
  const {
    createSession,
    retryCreation,
    discardCreation,
    pendingCreation,
    createdSession,
    isPending,
    error,
  } = useCreateSession();
  const { register, handleSubmit, reset } = useForm<{ name: string }>();

  const submit = handleSubmit(async ({ name }) => {
    try {
      await createSession(name);
    } catch {
      // The hook exposes the error for the form.
    }
  });

  if (createdSession)
    return <Navigate replace to={paths.session(createdSession.id) + search} />;

  return (
    <main className="page-container">
      <div className="create-layout">
        <div className="card">
          <div style={{ marginBottom: "0.75rem" }}>
            <span className="badge badge--primary">
              Шаг 1 из 2 · настройка сессии
            </span>
          </div>
          <h1 className="page-title">Создание сессии</h1>
          <p className="page-subtitle">
            Ведущий: <strong>{auth.user?.displayName}</strong>
          </p>

          {pendingCreation ? (
            <section className="alert alert--warning" style={{ marginTop: 0 }}>
              <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.05rem" }}>
                Незавершённое создание
              </h2>
              <p style={{ margin: "0 0 0.5rem", fontWeight: 600 }}>
                {pendingCreation.name}
              </p>
              <p style={{ margin: "0 0 1rem", fontSize: "0.85rem" }}>
                Сессия могла уже сохраниться на сервере. Повтор использует
                исходный запрос.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={isPending}
                  onClick={() => void retryCreation().catch(() => {})}
                >
                  {isPending ? "Создаём…" : "Восстановить создание"}
                </button>
                <button
                  type="button"
                  className="btn btn--secondary"
                  disabled={isPending}
                  onClick={() => {
                    reset({ name: pendingCreation.name });
                    discardCreation();
                  }}
                >
                  Отказаться от восстановления
                </button>
              </div>
              <p
                className="form-hint"
                style={{ marginTop: "0.75rem", color: "inherit" }}
              >
                Отказ удалит запись о попытке из этой вкладки. Новое создание
                может привести к появлению второй сессии.
              </p>
            </section>
          ) : (
            <form onSubmit={(event) => void submit(event)}>
              <fieldset className="form-fieldset" disabled={isPending}>
                <label className="form-field">
                  Название
                  <input
                    className="form-input"
                    placeholder="Например: Спринт #14: 13.10.2026"
                    aria-invalid={error?.code === "INVALID_SESSION_NAME"}
                    required
                    maxLength={100}
                    {...register("name")}
                  />
                  <span className="form-hint">От 1 до 100 символов</span>
                </label>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    marginTop: "0.5rem",
                  }}
                >
                  <Link {...back.linkProps} className="btn btn--ghost">
                    ← Назад
                  </Link>
                  <button type="submit" className="btn btn--primary">
                    {isPending ? "Создаём…" : "Создать"}
                  </button>
                </div>
              </fieldset>
            </form>
          )}

          {error && (
            <p role="alert" className="alert alert--error">
              {error.message}
            </p>
          )}
        </div>

        <aside className="card">
          <h2 style={{ margin: "0 0 1rem", fontSize: "1.0625rem" }}>
            Что будет дальше
          </h2>
          <ol className="steps-list">
            <li className="steps-list__item">
              <span className="steps-list__num">1</span>
              <span>
                Вы попадёте в лобби с очередью задач и статусом сессии.
              </span>
            </li>
            <li className="steps-list__item">
              <span className="steps-list__num">2</span>
              <span>
                Импортируйте CSV или начните без файла и добавьте задачи
                вручную.
              </span>
            </li>
            <li className="steps-list__item">
              <span className="steps-list__num">3</span>
              <span>
                Запустите оценку и зафиксируйте Story Points по каждой задаче.
              </span>
            </li>
          </ol>
        </aside>
      </div>
    </main>
  );
}
