import { Link, Navigate } from "react-router";
import type { ApiError } from "../api/client/error";
import { paths } from "../app/paths";
import { useAppReturn } from "../app/useAppReturn";
import type { Session } from "../api/sessions/sessions";
import type { SessionTask } from "../api/sessions/workflow";
import { useTaskQueue } from "../hooks/sessions/useTaskQueue";
import { useVoting } from "../hooks/sessions/useVoting";
import { useSessionSummary } from "../hooks/sessions/useSessionSummary";
import { CsvPanel } from "./csv-panel";

function ReadStatus({
  error,
  isStale,
  isLoading,
  isRefreshing,
  refresh,
}: {
  error: ApiError | null;
  isStale: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  refresh: () => Promise<unknown>;
}) {
  if (isLoading) return <p role="status">Загружаем данные…</p>;
  if (!error) return null;
  return (
    <>
      <p role="alert">
        {isStale ? "Показаны последние доступные данные. " : ""}
        {error.message}
      </p>
      <button
        disabled={isRefreshing}
        onClick={() => void refresh().catch(() => {})}
      >
        Обновить данные
      </button>
    </>
  );
}

function Tasks({ tasks }: { tasks: SessionTask[] }) {
  return (
    <ol className="task-list">
      {tasks.map((task, index) => (
        <li key={task.id} className="task-list__item">
          <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
            <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontFamily: "monospace" }}>
              {index + 1}.
            </span>
            <span
              style={{
                fontFamily: "monospace",
                fontWeight: 700,
                color: "var(--primary)",
                fontSize: "0.8125rem",
              }}
            >
              {task.externalId}
            </span>
            <span>{task.title}</span>
          </div>
          <span className="badge badge--pill">
            {task.finalStoryPoints ?? "—"} SP
          </span>
        </li>
      ))}
    </ol>
  );
}

export function LobbyWorkflow({
  sessionId,
  status,
}: {
  sessionId: string;
  status: Session["status"];
}) {
  const queue = useTaskQueue(sessionId);
  const voting = useVoting(sessionId);

  return (
    <div className={status === "CREATED" ? "lobby-grid lobby-grid--with-csv" : ""}>
      {status === "CREATED" && <CsvPanel sessionId={sessionId} />}

      <section className="card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: "1rem",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "1.125rem" }}>Очередь задач</h2>
          {queue.data && (
            <span className="badge badge--success">
              В очереди: {queue.data.totalTasks}
            </span>
          )}
        </div>

        <ReadStatus {...queue} />

        {queue.data &&
          (queue.data.totalTasks ? (
            <Tasks tasks={queue.data.tasks} />
          ) : (
            <div className="empty-state">
              <p style={{ margin: "0 0 0.25rem", fontWeight: 600, color: "var(--text-primary)" }}>
                Очередь пуста.
              </p>
              <p style={{ margin: 0, fontSize: "0.8125rem" }}>
                Загрузите CSV-файл слева, чтобы наполнить сессию задачами.
              </p>
            </div>
          ))}

        <div
          style={{
            marginTop: "1.25rem",
            paddingTop: "1rem",
            borderTop: "1px solid var(--border-color)",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
          }}
        >
          <Link
            to={paths.summary(sessionId)}
            state={{ appReturnTo: paths.session(sessionId) }}
            className="btn btn--ghost"
          >
            Посмотреть итоги
          </Link>

          <Link to={paths.t1Room(sessionId)} className="btn btn--ghost">
            Комната и приглашения (T1)
          </Link>

          {status === "TASKS_IMPORTED" && (
            <button
              type="button"
              className="btn btn--primary"
              disabled={!voting.canStart || voting.startState.isPending}
              onClick={() => void voting.start().catch(() => {})}
            >
              Начать оценку
            </button>
          )}
        </div>

        {voting.startState.error && (
          <p role="alert" className="alert alert--error">
            {voting.startState.error.message}
          </p>
        )}
      </section>
    </div>
  );
}

function EstimateForm({
  choices,
  disabled,
  selection,
  select,
  submit,
}: {
  choices: number[];
  disabled: boolean;
  selection: number | null;
  select: (storyPoints: number | null) => void;
  submit: (storyPoints: number) => void;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (selection !== null && !disabled) submit(selection);
      }}
    >
      <label>
        Оценка SP
        <select
          value={selection ?? ""}
          disabled={disabled}
          onChange={(event) => {
            const value = event.currentTarget.value;
            select(value === "" ? null : Number(value));
          }}
        >
          <option value="">Выберите карту</option>
          {choices.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
      </label>
      <button disabled={selection === null || disabled}>Подтвердить SP</button>
    </form>
  );
}

export function EstimateWorkflow({ sessionId }: { sessionId: string }) {
  const voting = useVoting(sessionId);
  if (voting.hasFinished && !voting.isStale && !voting.error)
    return <Navigate replace to={paths.summary(sessionId)} />;

  const current = voting.current?.state === "ready" ? voting.current : null;
  return (
    <>
      <ReadStatus {...voting} />
      {current && (
        <section>
          <p>
            Задача {current.progress.current} из {current.progress.total}
          </p>
          <h2>
            {current.task.externalId} {current.task.title}
          </h2>
          {current.task.description && <p>{current.task.description}</p>}
          {voting.retryStoryPoints !== undefined && (
            <p>
              Сервер мог сохранить оценку. Для повтора используйте{" "}
              {voting.retryStoryPoints} SP.
            </p>
          )}
          <EstimateForm
            key={current.task.id}
            selection={voting.selectedStoryPoints}
            select={voting.selectStoryPoints}
            choices={
              voting.retryStoryPoints === undefined
                ? current.storyPointScale
                : [voting.retryStoryPoints]
            }
            disabled={!voting.canEstimate || voting.estimateState.isPending}
            submit={(storyPoints) => {
              void voting
                .confirmEstimate({ taskId: current.task.id, storyPoints })
                .catch(() => {});
            }}
          />
        </section>
      )}
      {voting.estimateState.error && (
        <p role="alert">{voting.estimateState.error.message}</p>
      )}
      <Link
        to={paths.summary(sessionId)}
        state={{ appReturnTo: paths.estimate(sessionId) }}
      >
        Посмотреть итоги
      </Link>
    </>
  );
}

export function SummaryWorkflow({ sessionId }: { sessionId: string }) {
  const summary = useSessionSummary(sessionId);
  const data = summary.data;
  const backToEstimate = useAppReturn(paths.estimate(sessionId));
  const backToLobby = useAppReturn(paths.session(sessionId));
  return (
    <>
      <ReadStatus {...summary} />
      {data && (
        <>
          <p>
            Оценено задач: {data.estimatedTasks} из {data.totalTasks}. Сумма SP:{" "}
            {data.totalStoryPoints}.
          </p>
          <p>
            Согласие: {data.agreement ?? "—"}. Среднее время голосования:{" "}
            {data.averageVotingTime ?? "—"}.
          </p>
          <Tasks tasks={data.tasks} />
          {data.status === "IN_PROGRESS" &&
            data.estimatedTasks < data.totalTasks && (
              <Link {...backToEstimate.linkProps}>Вернуться к оценке</Link>
            )}
          {summary.canComplete && (
            <button
              disabled={summary.completeState.isPending}
              onClick={() => void summary.complete().catch(() => {})}
            >
              Завершить сессию
            </button>
          )}
          {["CREATED", "TASKS_IMPORTED"].includes(data.status) && (
            <Link {...backToLobby.linkProps}>В лобби</Link>
          )}
        </>
      )}
      {summary.completeState.error && (
        <p role="alert">{summary.completeState.error.message}</p>
      )}
    </>
  );
}
