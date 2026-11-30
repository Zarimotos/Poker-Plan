import { useForm } from "react-hook-form";
import { Link, Navigate, useParams } from "react-router";
import { paths } from "../app/paths";
import { useAuth } from "../hooks/auth/useAuth";
import { useCreateSession } from "../hooks/sessions/useCreateSession";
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
    <main>
      <h1>Создание сессии</h1>
      <p>Ведущий: {auth.user?.displayName}</p>
      {pendingCreation ? (
        <section>
          <h2>Незавершённое создание</h2>
          <p>{pendingCreation.name}</p>
          <p>
            Сессия могла уже сохраниться на сервере. Повтор использует исходный
            запрос.
          </p>
          <button
            disabled={isPending}
            onClick={() => void retryCreation().catch(() => {})}
          >
            Восстановить создание
          </button>
          <button
            disabled={isPending}
            onClick={() => {
              reset({ name: pendingCreation.name });
              discardCreation();
            }}
          >
            Отказаться от восстановления
          </button>
          <p>
            Отказ удалит запись о попытке из этой вкладки. Новое создание может
            привести к появлению второй сессии.
          </p>
        </section>
      ) : (
        <form onSubmit={(event) => void submit(event)}>
          <fieldset disabled={isPending}>
            <label>
              Название <input required maxLength={100} {...register("name")} />
            </label>
            <button type="submit">Создать</button>
          </fieldset>
        </form>
      )}
      {error && <p role="alert">{error.message}</p>}
      <button onClick={auth.logout}>Выйти</button>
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
  const { data, error, isStale, isLoading, isRefreshing, refresh } =
    useSession(sessionId);

  if (isLoading) return <p role="status">Загружаем сессию…</p>;
  if (data && !isStale) {
    if (view !== "summary" && data.status === "COMPLETED")
      return <Navigate replace to={paths.summary(data.id)} />;
    if (view === "lobby" && data.status === "IN_PROGRESS")
      return <Navigate replace to={paths.estimate(data.id)} />;
    if (
      view === "estimate" &&
      (data.status === "CREATED" || data.status === "TASKS_IMPORTED")
    ) {
      return <Navigate replace to={paths.session(data.id)} />;
    }
  }

  return (
    <main>
      <h1>
        {view === "estimate"
          ? "Оценка"
          : view === "summary"
            ? "Итоги"
            : "Лобби ведущего"}
      </h1>
      {error && (
        <p role="alert">
          {isStale ? "Показаны последние доступные данные. " : ""}
          {error.message}
        </p>
      )}
      {data && (
        <>
          <p>{data.name}</p>
          <p>Ведущий: {data.hostName}</p>
          <p>Статус: {statusLabels[data.status]}</p>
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
      {error && error.kind !== "client" && (
        <button
          disabled={isRefreshing}
          onClick={() => void refresh().catch(() => {})}
        >
          Повторить
        </button>
      )}
      <p>
        <Link to={paths.newSession}>Создать другую сессию</Link>
      </p>
      <button onClick={logout}>Выйти</button>
    </main>
  );
}
