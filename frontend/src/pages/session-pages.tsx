import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router";
import { paths } from "../app/paths";
import { useAuth } from "../hooks/auth/useAuth";
import { useCreateSession } from "../hooks/sessions/useCreateSession";
import { useSession } from "../hooks/sessions/useSession";
import type { SessionStatus } from "../hooks/sessions/useSession";

const statusLabels: Record<SessionStatus, string> = {
  CREATED: "Создана",
  TASKS_IMPORTED: "Задачи импортированы",
  IN_PROGRESS: "Оценка начата",
  COMPLETED: "Завершена",
};

export function CreateSessionPage() {
  const auth = useAuth();
  const { createSession, isPending, error } = useCreateSession();
  const { register, handleSubmit } = useForm<{ name: string }>();
  const navigate = useNavigate();

  const submit = handleSubmit(async ({ name }) => {
    try {
      const session = await createSession(name);
      void navigate(paths.session(session.id), { replace: true });
    } catch {
      // The hook exposes the error for the form.
    }
  });

  return (
    <main>
      <h1>Создание сессии</h1>
      <p>Ведущий: {auth.user?.displayName}</p>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={isPending}>
          <label>
            Название <input required maxLength={100} {...register("name")} />
          </label>
          <button type="submit">Создать</button>
        </fieldset>
      </form>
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
  const { data, error, isLoading, isRefreshing, refresh } =
    useSession(sessionId);

  if (isLoading) return <p role="status">Загружаем сессию…</p>;

  return (
    <main>
      <h1>
        {view === "estimate"
          ? "Оценка"
          : view === "summary"
            ? "Итоги"
            : "Лобби ведущего"}
      </h1>
      {error && <p role="alert">{error.message}</p>}
      {data && (
        <>
          <p>{data.name}</p>
          <p>Ведущий: {data.hostName}</p>
          <p>Статус: {statusLabels[data.status]}</p>
          {view !== "lobby" && (
            <>
              <p>Данные этого экрана будут подключены на этапе оценки.</p>
              <Link to={paths.session(data.id)}>В лобби</Link>
            </>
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
