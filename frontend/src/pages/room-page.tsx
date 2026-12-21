import { useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router";
import type { RoomRole, RoomSnapshot } from "../api/collaboration/room";
import { hostSessionPath, paths } from "../app/paths";
import { useAppReturn } from "../app/useAppReturn";
import { useRoom } from "../hooks/collaboration/useRoom";
import type { RoomContract } from "../hooks/collaboration/useRoom";
import { useRoomCommands } from "../hooks/collaboration/useRoomCommands";
import type { roomView } from "../hooks/collaboration/room-state";
import { Failure, run } from "./app-controls";
import { HistoryPanel, InvitationPanel, SummaryPanel } from "./room-panels";
import { LobbyWorkflow } from "./host-workflow";
import { QueuePanel } from "./managed-queue";
import { TaskDetails } from "./task-details";

const viewLabel: Record<ReturnType<typeof roomView>, string> = {
  empty: "Ожидаем первую задачу",
  preparing: "Подготовка сессии",
  lobby: "Ожидаем начала",
  "waiting-round": "Ожидаем открытия раунда",
  voting: "Голосование",
  "waiting-reveal": "Ожидаем раскрытия",
  discussion: "Обсуждение",
  "round-completed": "Раунд завершён",
  "next-task": "Ожидаем раунда для следующей задачи",
  "all-estimated": "Все задачи оценены",
  completed: "Сессия завершена",
};

export function HostSessionPage() {
  return <SessionRoom role="HOST" />;
}

export function ParticipantRoomPage() {
  return <SessionRoom role="PARTICIPANT" />;
}

function SessionRoom({ role }: { role: RoomRole }) {
  const { sessionId, phase } = useParams();
  const { pathname, search, hash, state } = useLocation();
  const room = useRoom(sessionId, role);
  const commands = useRoomCommands(room);
  const snapshot = room.snapshot;
  const host = role === "HOST";
  const phasePath = snapshot
    ? hostSessionPath({ id: snapshot.sessionId, status: snapshot.status })
    : paths.sessionList;
  const requestedSummary = host && phase === "summary";
  const completed = snapshot?.status === "COMPLETED";
  const active = snapshot?.status === "IN_PROGRESS";
  const summary = requestedSummary || completed;
  const destination =
    snapshot &&
    (requestedSummary ? paths.summary(snapshot.sessionId) : phasePath);
  const back = useAppReturn(phasePath + search);

  if (host && phase && phase !== "estimate" && phase !== "summary") {
    return (
      <main className="page-container">
        <h1>Страница не найдена</h1>
      </main>
    );
  }
  if (host && room.fresh && destination && pathname !== destination) {
    return <Navigate replace to={destination + search + hash} state={state} />;
  }

  return (
    <main className="page-container session-room">
      {!snapshot && (
        <section className="card">
          <h1 className="page-title">
            {room.denied ? "Сессия недоступна" : "Комната"}
          </h1>
          {room.isLoading && <p role="status">Загружаем комнату…</p>}
          <Failure error={room.error} />
          {room.denied
            ? !host && (
                <Link className="btn btn--secondary" to={paths.join}>
                  Открыть другое приглашение
                </Link>
              )
            : room.error && (
                <button
                  type="button"
                  className="btn btn--secondary"
                  disabled={room.isRefreshing}
                  onClick={() => run(room.refresh)}
                >
                  Обновить комнату
                </button>
              )}
        </section>
      )}
      {snapshot && (
        <>
          <section className="card session-header">
            <div>
              <p className="page-subtitle" role="status">
                {summary && !completed
                  ? "Сводка сессии"
                  : room.view && viewLabel[room.view]}
              </p>
              <h1 className="page-title">{snapshot.sessionName}</h1>
              <p>
                Оценено {snapshot.progress.estimatedTasks} из{" "}
                {snapshot.progress.totalTasks}
              </p>
            </div>
            <div className="room-host">
              <div className="avatar-circle" aria-hidden="true">
                {snapshot.host.displayName
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((part) => part[0])
                  .join("")
                  .toUpperCase()}
              </div>
              <div>
                <strong>{snapshot.host.displayName}</strong>
                <div>Ведущий</div>
              </div>
            </div>
          </section>
          <div className="room-actions">
            {host && !active && !summary && (
              <Link
                className="btn btn--ghost"
                to={paths.newSession + search}
                state={{ appReturnTo: pathname + search + hash }}
              >
                Создать другую сессию
              </Link>
            )}
            {host && active && snapshot.currentTask && !summary && (
              <Link
                className="btn btn--secondary"
                to={paths.summary(snapshot.sessionId) + search}
                state={{ appReturnTo: phasePath + search }}
              >
                Частичные итоги
              </Link>
            )}
            {requestedSummary && !completed && (
              <Link {...back.linkProps} className="btn btn--ghost">
                {active ? "Вернуться к оценке" : "В лобби"}
              </Link>
            )}
            {room.synchronization === "pending" && (
              <span role="status">Сверяем состояние комнаты…</span>
            )}
            {room.connection !== "connected" && (
              <>
                <span role="status">
                  {room.connection === "connecting" ||
                  room.connection === "reconnecting"
                    ? "Подключаемся…"
                    : "Обновляем комнату через API"}
                </span>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => run(room.reconnect)}
                >
                  Переподключиться
                </button>
              </>
            )}
          </div>
          <Failure error={room.error} />
          <Failure error={commands.error} />
          {commands.pending && (
            <p role="status">Сверяем результат команды с сервером…</p>
          )}
          {commands.recovery && (
            <div className="alert alert--warning">
              <p>Результат команды требует сверки.</p>
              <button
                type="button"
                className="btn btn--secondary"
                disabled={!!commands.pending}
                onClick={() => run(commands.recover)}
              >
                Восстановить команду
              </button>
            </div>
          )}
          {summary ? (
            <>
              <SummaryPanel room={room} />
              {active && <QueuePanel room={room} />}
              {host &&
                !completed &&
                snapshot.progress.totalTasks > 0 &&
                snapshot.progress.totalTasks ===
                  snapshot.progress.estimatedTasks && (
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={!commands.actions.complete}
                    onClick={() => run(commands.complete)}
                  >
                    Завершить сессию
                  </button>
                )}
            </>
          ) : (
            <>
              {host && !active && (
                <LobbyWorkflow
                  key={snapshot.sessionId}
                  room={room}
                  commands={commands}
                  search={search}
                />
              )}
              <div className={active ? "room-grid" : undefined}>
                {active && (
                  <EstimateWorkflow
                    room={room}
                    commands={commands}
                    search={search}
                  />
                )}
                <aside className="room-sidebar">
                  <Participants snapshot={snapshot} />
                  {active && <HistoryPanel room={room} />}
                  {host && active && <InvitationPanel room={room} />}
                  {!host && !active && <QueuePanel inline room={room} />}
                </aside>
              </div>
            </>
          )}
          <Diagnostics
            snapshot={snapshot}
            connection={room.connection}
            synchronization={room.synchronization}
            error={commands.error ?? room.error}
          >
            <button
              type="button"
              className="btn btn--secondary"
              disabled={room.isRefreshing}
              onClick={() => run(room.refresh)}
            >
              Обновить комнату
            </button>
          </Diagnostics>
        </>
      )}
    </main>
  );
}

function Participants({ snapshot }: { snapshot: RoomSnapshot }) {
  return (
    <section className="card">
      <h2>Участники</h2>
      <ul>
        {snapshot.participants.map((person) => (
          <li key={person.id}>
            {person.displayName} ·{" "}
            {person.role === "HOST" ? "ведущий" : "участник"}
            {snapshot.round &&
              (person.hasVoted ? " · голос принят" : " · ожидаем голос")}
          </li>
        ))}
      </ul>
    </section>
  );
}

function EstimateWorkflow({
  room,
  commands,
  search,
}: {
  room: RoomContract;
  commands: ReturnType<typeof useRoomCommands>;
  search: string;
}) {
  const snapshot = room.snapshot;
  if (!snapshot) return null;
  const task = snapshot.currentTask;
  const round = snapshot.round;
  return (
    <article className="card">
      {!round && snapshot.lastCompletedRound && (
        <p>
          Предыдущий раунд завершён с итогом{" "}
          <strong>{snapshot.lastCompletedRound.finalStoryPoints}</strong> SP.
        </p>
      )}
      {task ? (
        <>
          <h2>Текущая задача</h2>
          <p>
            Задача {snapshot.progress.estimatedTasks + 1} из{" "}
            {snapshot.progress.totalTasks}
          </p>
          {task.wasSkipped && (
            <span className="badge badge--pill">Пропускалась ранее</span>
          )}
          <TaskDetails task={task} />

          {!round && room.role === "HOST" && (
            <button
              type="button"
              className="btn btn--primary"
              disabled={!commands.actions.open}
              onClick={() => run(commands.open)}
            >
              Открыть раунд
            </button>
          )}
          {round && (
            <Round
              key={`${room.actor}:${task.id}:${round.id}`}
              room={snapshot}
              round={round}
              commands={commands}
            />
          )}
        </>
      ) : snapshot.progress.totalTasks === 0 ? (
        <>
          <h2>Очередь пуста</h2>
          <p>
            {room.role === "HOST"
              ? "Добавьте первую задачу, чтобы открыть раунд."
              : "Ожидаем, когда ведущий добавит задачу."}
          </p>
        </>
      ) : (
        <>
          <h2>Все задачи оценены</h2>
          {room.role === "HOST" ? (
            <>
              <p>
                Добавьте задачу, чтобы продолжить оценивание, или завершите
                сессию.
              </p>
              <SummaryPanel room={room} embedded />
              <div className="room-actions">
                <Link
                  className="btn btn--ghost"
                  to={paths.summary(snapshot.sessionId) + search}
                  state={{
                    appReturnTo: paths.estimate(snapshot.sessionId) + search,
                  }}
                >
                  Перейти к итогам
                </Link>
                <button
                  className="btn btn--primary"
                  disabled={!commands.actions.complete}
                  onClick={() => run(commands.complete)}
                >
                  Завершить сессию
                </button>
              </div>
            </>
          ) : (
            <p>Ожидаем решения ведущего.</p>
          )}
        </>
      )}
      <QueuePanel room={room} key={snapshot.sessionId} />
    </article>
  );
}

function Round({
  room,
  round,
  commands,
}: {
  room: RoomSnapshot;
  round: NonNullable<RoomSnapshot["round"]>;
  commands: ReturnType<typeof useRoomCommands>;
}) {
  const [vote, setVote] = useState<number | null>(null);
  const [final, setFinal] = useState<number | null>(null);
  return (
    <section className="round-panel" aria-label="Раунд оценки">
      {round.ownVote !== null && (
        <p className="round-panel__vote">
          Ваш голос <strong>{round.ownVote}</strong> SP
        </p>
      )}
      {round.phase === "VOTING" && (
        <>
          {round.ownVote === null && (
            <form
              className="round-panel__form"
              onSubmit={(event) => {
                event.preventDefault();
                if (vote !== null) run(() => commands.vote(vote));
              }}
            >
              <Scale
                label="Ваш выбор SP"
                values={room.storyPointScale}
                value={vote}
                onChange={setVote}
                disabled={!commands.actions.vote}
              />
              <button
                type="submit"
                className="btn btn--primary"
                disabled={vote === null || !commands.actions.vote}
              >
                Подтвердить голос
              </button>
            </form>
          )}
          {room.role === "HOST" && (
            <button
              className="btn btn--secondary"
              type="button"
              disabled={!commands.actions.reveal}
              onClick={() => run(commands.reveal)}
            >
              Раскрыть голоса
            </button>
          )}
        </>
      )}
      {round.votes && (
        <section className="round-panel__results">
          <h3>Раскрытые голоса</h3>
          <ul className="vote-results">
            {round.votes.map((entry) => (
              <li key={entry.participantId}>
                {
                  room.participants.find(
                    (person) => person.id === entry.participantId,
                  )?.displayName
                }
                {" · "}
                <strong>{entry.storyPoints} SP</strong>
              </li>
            ))}
          </ul>
          <Statistics round={round} />
          {room.role === "PARTICIPANT" && (
            <p>Ожидаем итоговую оценку ведущего.</p>
          )}
        </section>
      )}
      {room.role === "HOST" && round.phase === "REVEALED" && (
        <form
          className="round-panel__form"
          onSubmit={(event) => {
            event.preventDefault();
            if (final !== null) run(() => commands.finalize(final));
          }}
        >
          <Scale
            label="Итоговый SP"
            values={room.storyPointScale}
            value={final}
            onChange={setFinal}
            disabled={!commands.actions.finalize}
          />
          <button
            type="submit"
            className="btn btn--primary"
            disabled={final === null || !commands.actions.finalize}
          >
            Зафиксировать итоговый SP
          </button>
        </form>
      )}
    </section>
  );
}

function Scale({
  label,
  values,
  value,
  onChange,
  disabled,
}: {
  label: string;
  values: number[];
  value: number | null;
  onChange(value: number | null): void;
  disabled: boolean;
}) {
  return (
    <label className="form-field">
      {label}{" "}
      <select
        className="form-select"
        value={value ?? ""}
        disabled={disabled}
        onChange={(event) => {
          const next = event.currentTarget.value;
          onChange(next === "" ? null : Number(next));
        }}
      >
        <option value="">Выберите карту</option>
        {values.map((points) => (
          <option key={points} value={points}>
            {points}
          </option>
        ))}
      </select>
    </label>
  );
}

function Diagnostics({
  snapshot,
  connection,
  synchronization,
  error,
  children,
}: {
  snapshot: RoomSnapshot;
  connection: RoomContract["connection"];
  synchronization: RoomContract["synchronization"];
  children: React.ReactNode;
  error: unknown;
}) {
  return (
    <details className="room-diagnostics">
      <summary>Диагностика комнаты</summary>
      <dl>
        <dt>Роль</dt>
        <dd>{snapshot.role}</dd>
        <dt>Session ID</dt>
        <dd>{snapshot.sessionId}</dd>
        <dt>Participant ID</dt>
        <dd>{snapshot.participantId}</dd>
        <dt>Статус</dt>
        <dd>{snapshot.status}</dd>
        <dt>Task ID</dt>
        <dd>{snapshot.currentTask?.id ?? "—"}</dd>
        <dt>Round ID</dt>
        <dd>{snapshot.round?.id ?? "—"}</dd>
        <dt>Фаза</dt>
        <dd>{snapshot.round?.phase ?? "—"}</dd>
        <dt>Revision</dt>
        <dd>{snapshot.revision}</dd>
        <dt>SignalR</dt>
        <dd data-testid="signalr-state">{connection}</dd>
        <dt>Снимок</dt>
        <dd>{synchronization}</dd>
      </dl>
      <Failure error={error} showCode />
      {children}
    </details>
  );
}

function Statistics({ round }: { round: NonNullable<RoomSnapshot["round"]> }) {
  const values = round.votes?.map((v) => v.storyPoints).sort((a, b) => a - b);
  if (!values?.length) return null;
  const min = values[0]!,
    max = values[values.length - 1]!;
  const middle = Math.floor(values.length / 2);
  const median =
    (values[middle]! + values[Math.floor((values.length - 1) / 2)]!) / 2;
  const average =
    round.statistics?.average ??
    values.reduce((sum, n) => sum + n, 0) / values.length;
  const counts = new Map<number, number>();
  for (const n of values) counts.set(n, (counts.get(n) ?? 0) + 1);
  return (
    <>
      <p>
        Голосов {values.length}, минимум {min}, максимум {max}, среднее{" "}
        {average.toLocaleString("ru-RU", { maximumFractionDigits: 2 })}, медиана{" "}
        {median}, разброс {max - min}
      </p>
      <p>
        Распределение ·{" "}
        {Array.from(counts, ([n, count]) => n + " SP × " + count).join(" · ")}
      </p>
    </>
  );
}
