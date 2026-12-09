import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation, useParams } from "react-router";
import { hostSessionPath, paths, safeHostReturnTo } from "../app/paths";
import { useAppReturn } from "../app/useAppReturn";
import { useAuth } from "../hooks/auth/useAuth";
import { useCreateSession } from "../hooks/sessions/useCreateSession";
import { useRememberSession } from "../hooks/sessions/useLastSession";
import { useSession } from "../hooks/sessions/useSession";
import type { SessionStatus } from "../hooks/sessions/useSession";
import {
  EstimateWorkflow,
  LobbyWorkflow,
  SummaryWorkflow,
} from "./host-workflow";

const statusLabels: Record<SessionStatus, string> = {
  CREATED: "Создана",
  TASKS_IMPORTED: "Задачи импортированы",
  IN_PROGRESS: "Оценка начата",
  COMPLETED: "Завершена",
};

export function CreateSessionPage() {
  const auth = useAuth();
  const { state } = useLocation();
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
    return <Navigate replace to={paths.session(createdSession.id)} />;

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
                  Восстановить создание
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
                    aria-invalid={Boolean(error)}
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
                Загрузите задачи из CSV-файла и назначьте нужные колонки.
              </span>
            </li>
            <li className="steps-list__item">
              <span className="steps-list__num">3</span>
              <span>
                Запустите оценку и зафиксируйте Story Points по каждой задаче.
              </span>
            </li>
          </ol>
          <div className="info-note">
            Подсказки из истории и гостевое подключение команды подключатся в
            следующих обновлениях.
          </div>
        </aside>
      </div>
    </main>
  );
}

export function HostSessionPage({
  view = "lobby",
}: {
  view?: "lobby" | "estimate" | "summary";
}) {
  const { logout } = useAuth();
  const { sessionId } = useParams();
  const location = useLocation();
  const { data, error, isStale, isLoading, isRefreshing, refresh } =
    useSession(sessionId);
  useRememberSession(error || isRefreshing ? undefined : data);

  if (isLoading) {
    return (
      <main className="page-container">
        <p role="status">Загружаем сессию…</p>
      </main>
    );
  }

  if (data && !error && !isRefreshing) {
    const destination = hostSessionPath(data);
    if (view === "lobby" && destination !== paths.session(data.id))
      return <Navigate replace to={destination} />;
    if (view === "estimate" && destination !== paths.estimate(data.id))
      return <Navigate replace to={destination} />;
  }

  const hostInitials = (data?.hostName ?? "В")
    .split(" ")
    .map((part) => part)
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <main className="page-container">
      <div className="card session-header">
        <div>
          <span
            className="badge badge--primary"
            style={{ marginBottom: "0.5rem" }}
          >
            {view === "estimate"
              ? "Оценка"
              : view === "summary"
                ? "Итоги"
                : "Лобби ведущего"}
          </span>
          <h1 className="page-title" style={{ marginBottom: "0.25rem" }}>
            {data ? data.name : "Лобби ведущего"}
          </h1>
          {data && (
            <p
              style={{
                margin: 0,
                fontSize: "0.875rem",
                color: "var(--text-secondary)",
              }}
            >
              Статус: <strong>{statusLabels[data.status]}</strong>
            </p>
          )}
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "1rem",
          }}
        >
          {data && (
            <div
              style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}
            >
              <div className="avatar-circle">{hostInitials}</div>
              <div style={{ fontSize: "0.875rem", lineHeight: 1.3 }}>
                <div style={{ fontWeight: 600 }}>{data.hostName}</div>
                <div
                  style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}
                >
                  Ведущий
                </div>
              </div>
            </div>
          )}

          <div style={{ display: "flex", gap: "0.5rem" }}>
            <Link
              to={paths.newSession}
              state={{
                appReturnTo:
                  location.pathname + location.search + location.hash,
              }}
              className="btn btn--secondary"
              style={{ fontSize: "0.875rem" }}
            >
              Создать другую сессию
            </Link>
            <button
              type="button"
              onClick={logout}
              className="btn btn--ghost"
              style={{ fontSize: "0.875rem" }}
            >
              Выйти
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="alert alert--error" style={{ marginBottom: "1.25rem" }}>
          <p role="alert" style={{ margin: 0 }}>
            {isStale ? "Показаны последние доступные данные. " : ""}
            {error.message}
          </p>
          {error.kind !== "client" && (
            <button
              type="button"
              className="btn btn--secondary"
              style={{ marginTop: "0.75rem" }}
              disabled={isRefreshing}
              onClick={() => void refresh().catch(() => {})}
            >
              Повторить
            </button>
          )}
        </div>
      )}
      {data && (
        <>
          {view === "lobby" && (
            <LobbyWorkflow
              key={data.id}
              sessionId={data.id}
              status={data.status}
            />
          )}
          {view === "estimate" && (
            <EstimateWorkflow key={data.id} sessionId={data.id} />
          )}
          {view === "summary" && (
            <SummaryWorkflow key={data.id} sessionId={data.id} />
          )}
        </>
      )}
    </main>
  );
}
