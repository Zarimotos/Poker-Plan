import { Link, Navigate } from "react-router";
import type { ApiError } from "../api/client/error";
import { paths } from "../app/paths";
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
    <ol>
      {tasks.map((task) => (
        <li key={task.id}>
          {task.externalId} {task.title} — {task.finalStoryPoints ?? "—"} SP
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
    <>
      {status === "CREATED" && <CsvPanel sessionId={sessionId} />}
      <section>
        <h2>Очередь задач</h2>
        <ReadStatus {...queue} />
        {queue.data &&
          (queue.data.totalTasks ? (
            <Tasks tasks={queue.data.tasks} />
          ) : (
            <p>Очередь пуста.</p>
          ))}
      </section>
      {status === "TASKS_IMPORTED" && (
        <button
          disabled={!voting.canStart || voting.startState.isPending}
          onClick={() => void voting.start().catch(() => {})}
        >
          Начать оценку
        </button>
      )}
      {voting.startState.error && (
        <p role="alert">{voting.startState.error.message}</p>
      )}
      <p>
        <Link to={paths.summary(sessionId)}>Посмотреть итоги</Link>
      </p>
    </>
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
      <Link to={paths.summary(sessionId)}>Посмотреть итоги</Link>
    </>
  );
}

export function SummaryWorkflow({ sessionId }: { sessionId: string }) {
  const summary = useSessionSummary(sessionId);
  const data = summary.data;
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
              <Link to={paths.estimate(sessionId)}>Вернуться к оценке</Link>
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
            <Link to={paths.session(sessionId)}>В лобби</Link>
          )}
        </>
      )}
      {summary.completeState.error && (
        <p role="alert">{summary.completeState.error.message}</p>
      )}
    </>
  );
}
