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
          <div
            style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}
          >
            <span
              style={{
                fontSize: "0.75rem",
                color: "var(--text-muted)",
                fontFamily: "monospace",
              }}
            >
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
    <div
      className={status === "CREATED" ? "lobby-grid lobby-grid--with-csv" : ""}
    >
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
              <p
                style={{
                  margin: "0 0 0.25rem",
                  fontWeight: 600,
                  color: "var(--text-primary)",
                }}
              >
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
  isPending,
  selection,
  select,
  submit,
}: {
  choices: number[];
  disabled: boolean;
  isPending: boolean;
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
      <div role="group" aria-label="Оценка SP" className="estimate-deck">
        {choices.map((choice) => {
          const isSelected = selection === choice;
          const isSending = isSelected && isPending;
          const isAccepted = choices.length === 1 && isSelected && !isPending;
          const isClosed = disabled && !isSending && !isAccepted;

          let cardClass = "sp-card";
          let statusLabel = "";

          if (isSending) {
            cardClass += " sp-card--sending";
            statusLabel = "Отправка...";
          } else if (isAccepted) {
            cardClass += " sp-card--accepted";
            statusLabel = "Принято";
          } else if (isSelected) {
            cardClass += " sp-card--selected";
            statusLabel = "Выбрано";
          } else if (isClosed) {
            statusLabel = "Закрыто";
          }

          return (
            <button
              key={choice}
              type="button"
              aria-pressed={isSelected}
              disabled={disabled}
              onClick={() => select(isSelected ? null : choice)}
              className={cardClass}
            >
              <span className="sp-card__value">{choice}</span>
              {statusLabel && (
                <span aria-hidden="true" className="sp-card__status">
                  {statusLabel}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <button
        type="submit"
        className="btn btn--primary"
        disabled={selection === null || disabled}
      >
        {isPending ? "Сохраняем…" : "Подтвердить SP"}
      </button>
    </form>
  );
}

export function EstimateWorkflow({ sessionId }: { sessionId: string }) {
  const voting = useVoting(sessionId);
  if (voting.hasFinished && !voting.isStale && !voting.error)
    return <Navigate replace to={paths.summary(sessionId)} />;

  const current = voting.current?.state === "ready" ? voting.current : null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <ReadStatus {...voting} />
      {current && (
        <section className="card">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "0.75rem",
            }}
          >
            <span className="badge badge--primary">
              Задача {current.progress.current} из {current.progress.total}
            </span>
            <span
              style={{
                fontFamily: "monospace",
                fontWeight: 700,
                color: "var(--primary)",
                fontSize: "0.875rem",
              }}
            >
              {current.task.externalId}
            </span>
          </div>

          <h2
            className="page-title"
            style={{ fontSize: "1.25rem", marginBottom: "0.5rem" }}
          >
            {current.task.title}
          </h2>
          {current.task.description && (
            <p className="page-subtitle" style={{ marginBottom: "1rem" }}>
              {current.task.description}
            </p>
          )}

          {voting.retryStoryPoints !== undefined && (
            <p className="alert alert--warning" style={{ marginTop: 0 }}>
              Сервер мог сохранить оценку. Для повтора используйте{" "}
              <strong>{voting.retryStoryPoints} SP</strong>.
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
            isPending={voting.estimateState.isPending}
            submit={(storyPoints) => {
              void voting
                .confirmEstimate({ taskId: current.task.id, storyPoints })
                .catch(() => {});
            }}
          />
        </section>
      )}

      {voting.estimateState.error && (
        <p role="alert" className="alert alert--error" style={{ marginTop: 0 }}>
          {voting.estimateState.error.message}
        </p>
      )}

      <div>
        <Link
          to={paths.summary(sessionId)}
          state={{ appReturnTo: paths.estimate(sessionId) }}
          className="btn btn--ghost"
        >
          Посмотреть итоги
        </Link>
      </div>
    </div>
  );
}

export function SummaryWorkflow({ sessionId }: { sessionId: string }) {
  const summary = useSessionSummary(sessionId);
  const data = summary.data;
  const backToEstimate = useAppReturn(paths.estimate(sessionId));
  const backToLobby = useAppReturn(paths.session(sessionId));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <ReadStatus {...summary} />
      {data && (
        <section className="card">
          <h2
            className="page-title"
            style={{ fontSize: "1.25rem", marginBottom: "1rem" }}
          >
            Итоги сессии
          </h2>

          <div className="summary-metrics">
            <div className="metric-card">
              <div className="metric-card__label">Оценено задач</div>
              <div className="metric-card__value">
                {data.estimatedTasks} из {data.totalTasks}
              </div>
            </div>
            <div className="metric-card">
              <div className="metric-card__label">Сумма SP</div>
              <div className="metric-card__value">{data.totalStoryPoints}</div>
            </div>
            <div className="metric-card">
              <div className="metric-card__label">Согласие</div>
              <div className="metric-card__value">{data.agreement ?? "—"}</div>
            </div>
            <div className="metric-card">
              <div className="metric-card__label">
                Среднее время голосования
              </div>
              <div className="metric-card__value">
                {data.averageVotingTime ?? "—"}
              </div>
            </div>
          </div>

          <Tasks tasks={data.tasks} />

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
            <div style={{ display: "flex", gap: "0.5rem" }}>
              {data.status === "IN_PROGRESS" &&
                data.estimatedTasks < data.totalTasks && (
                  <Link
                    {...backToEstimate.linkProps}
                    className="btn btn--secondary"
                  >
                    Вернуться к оценке
                  </Link>
                )}
              {["CREATED", "TASKS_IMPORTED"].includes(data.status) && (
                <Link {...backToLobby.linkProps} className="btn btn--secondary">
                  В лобби
                </Link>
              )}
            </div>

            {summary.canComplete && (
              <button
                type="button"
                className="btn btn--primary"
                disabled={summary.completeState.isPending}
                onClick={() => void summary.complete().catch(() => {})}
              >
                {summary.completeState.isPending
                  ? "Завершаем…"
                  : "Завершить сессию"}
              </button>
            )}
          </div>
        </section>
      )}

      {summary.completeState.error && (
        <p role="alert" className="alert alert--error" style={{ marginTop: 0 }}>
          {summary.completeState.error.message}
        </p>
      )}
    </div>
  );
}
