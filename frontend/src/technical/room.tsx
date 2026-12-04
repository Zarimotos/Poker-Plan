import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import type { RoomRole, RoomSnapshot } from "../api/collaboration/room";
import { paths } from "../app/paths";
import { useAppReturn } from "../app/useAppReturn";
import { useAuth } from "../hooks/auth/useAuth";
import { useRoom } from "../hooks/collaboration/useRoom";
import type { RoomContract } from "../hooks/collaboration/useRoom";
import { useRoomCommands } from "../hooks/collaboration/useRoomCommands";
import type { roomView } from "../hooks/collaboration/room-state";
import { Failure, run, TechnicalNav, TechnicalPage } from "./common";
import { TechnicalCsv } from "./csv";
import {
  HistoryPanel,
  InvitationPanel,
  QueuePanel,
  SimilarPanel,
  SummaryPanel,
} from "./resources";

const viewLabel: Record<ReturnType<typeof roomView>, string> = {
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

export function TechnicalRoom({
  role = "HOST",
  initialSummary = false,
}: {
  role?: RoomRole;
  initialSummary?: boolean;
}) {
  const { sessionId } = useParams();
  return (
    <RoomScreen
      key={`${role}:${sessionId}`}
      sessionId={sessionId}
      role={role}
      initialSummary={initialSummary}
    />
  );
}

function RoomScreen({
  sessionId,
  role,
  initialSummary,
}: {
  sessionId?: string;
  role: RoomRole;
  initialSummary: boolean;
}) {
  const auth = useAuth();
  return (
    <Room
      key={`${role}:${sessionId}:${role === "HOST" ? auth.user?.id : ""}`}
      sessionId={sessionId}
      role={role}
      initialSummary={initialSummary}
    />
  );
}

function Room({
  sessionId,
  role,
  initialSummary,
}: {
  sessionId?: string;
  role: RoomRole;
  initialSummary: boolean;
}) {
  const auth = useAuth();
  const room = useRoom(sessionId, role);
  const commands = useRoomCommands(room);
  const [params] = useSearchParams();
  const summary = initialSummary || params.get("view") === "summary";
  const snapshot = room.snapshot;
  const legacyDestination =
    snapshot?.status === "IN_PROGRESS"
      ? paths.estimate(room.id ?? "")
      : paths.session(room.id ?? "");
  const legacyBack = useAppReturn(legacyDestination);
  return (
    <TechnicalPage>
      <TechnicalNav />
      {role === "HOST" && <button onClick={auth.logout}>Выйти</button>}
      {room.isLoading && <p role="status">Загружаем комнату…</p>}
      <Failure error={room.error} />
      <button disabled={room.isRefreshing} onClick={() => run(room.refresh)}>
        Обновить комнату
      </button>
      {room.connection !== "connected" && !room.denied && (
        <button onClick={() => run(room.reconnect)}>Переподключиться</button>
      )}
      {room.denied && (
        <section>
          <h1>Сессия недоступна</h1>
          {role === "PARTICIPANT" ? (
            <Link to={paths.join}>Открыть другое приглашение</Link>
          ) : (
            <Link to={paths.sessionList}>Вернуться к сессиям</Link>
          )}
        </section>
      )}
      {snapshot && (
        <>
          <h1>{snapshot.sessionName}</h1>
          <p role="status">{room.view && viewLabel[room.view]}</p>
          {snapshot.status === "IN_PROGRESS" &&
            !snapshot.round &&
            snapshot.lastCompletedRound && (
              <p>
                Предыдущий раунд завершён с итогом{" "}
                <strong>{snapshot.lastCompletedRound.finalStoryPoints}</strong>{" "}
                SP.
              </p>
            )}
          {room.isStale && (
            <p role="status">
              Состояние проверяется. Показан последний полученный снимок.
            </p>
          )}
          <p>
            Ведущий {snapshot.host.displayName}. Оценено{" "}
            {snapshot.progress.estimatedTasks} из {snapshot.progress.totalTasks}
            .
          </p>
          <Diagnostics
            snapshot={snapshot}
            connection={room.connection}
            error={commands.error ?? room.error}
          />
          <section>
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
          <Failure error={commands.error} />
          {commands.pending && (
            <p role="status">Сверяем результат команды с сервером…</p>
          )}
          {commands.recovery && (
            <p>
              Результат команды требует сверки.{" "}
              <button
                disabled={!!commands.pending}
                onClick={() => run(commands.recover)}
              >
                Восстановить команду
              </button>
            </p>
          )}
          {role === "HOST" && snapshot.status !== "COMPLETED" && !summary && (
            <>
              {snapshot.status === "CREATED" && (
                <TechnicalCsv
                  sessionId={snapshot.sessionId}
                  afterImport={room.refresh}
                />
              )}
              <InvitationPanel room={room} />
              <HistoryPanel room={room} />
              {snapshot.status !== "CREATED" && <QueuePanel room={room} />}
              {snapshot.status === "TASKS_IMPORTED" && (
                <button
                  disabled={!commands.actions.start}
                  onClick={() => run(commands.start)}
                >
                  Начать оценивание
                </button>
              )}
              {snapshot.status === "IN_PROGRESS" && (
                <Link to="?view=summary">Частичные итоги</Link>
              )}
            </>
          )}
          {snapshot.status === "IN_PROGRESS" && !summary && (
            <>
              {snapshot.currentTask && (
                <section>
                  <h2>Текущая задача</h2>
                  <h3>
                    {snapshot.currentTask.externalId} ·{" "}
                    {snapshot.currentTask.title}
                  </h3>
                  {snapshot.currentTask.description && (
                    <p>{snapshot.currentTask.description}</p>
                  )}
                  <SimilarPanel room={room} />
                  {!snapshot.round && role === "HOST" && (
                    <button
                      disabled={!commands.actions.open}
                      onClick={() => run(commands.open)}
                    >
                      Открыть раунд
                    </button>
                  )}
                  {snapshot.round && (
                    <Round
                      key={`${snapshot.currentTask.id}:${snapshot.round.id}`}
                      room={snapshot}
                      round={snapshot.round}
                      commands={commands}
                    />
                  )}
                </section>
              )}
              {!snapshot.currentTask && role === "HOST" && (
                <button
                  disabled={!commands.actions.complete}
                  onClick={() => run(commands.complete)}
                >
                  Завершить сессию
                </button>
              )}
            </>
          )}
          {summary &&
            snapshot.status !== "COMPLETED" &&
            (initialSummary ? (
              <Link {...legacyBack.linkProps}>
                {snapshot.status === "IN_PROGRESS"
                  ? "Вернуться к оценке"
                  : "В лобби"}
              </Link>
            ) : (
              <Link to={paths.t1Room(snapshot.sessionId)}>
                Вернуться в комнату
              </Link>
            ))}
          {(summary || snapshot.status === "COMPLETED") && (
            <SummaryPanel room={room} />
          )}
        </>
      )}
    </TechnicalPage>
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
    <section>
      {round.ownVote !== null && (
        <p>
          Ваш голос <strong>{round.ownVote}</strong> SP
        </p>
      )}
      {round.phase === "VOTING" && (
        <>
          {round.ownVote === null && (
            <form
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
              <button disabled={vote === null || !commands.actions.vote}>
                Подтвердить голос
              </button>
            </form>
          )}
          {room.role === "HOST" && (
            <button
              disabled={!commands.actions.reveal}
              onClick={() => run(commands.reveal)}
            >
              Раскрыть голоса
            </button>
          )}
        </>
      )}
      {round.votes && (
        <section>
          <h3>Раскрытые голоса</h3>
          <ul>
            {round.votes.map((entry) => (
              <li key={entry.participantId}>
                {
                  room.participants.find(
                    (person) => person.id === entry.participantId,
                  )?.displayName
                }{" "}
                · {entry.storyPoints} SP
              </li>
            ))}
          </ul>
          {round.statistics && (
            <p>
              Голосов {round.statistics.voteCount}, минимум{" "}
              {round.statistics.min}, максимум {round.statistics.max}, среднее{" "}
              {round.statistics.average}
            </p>
          )}
          {room.role === "PARTICIPANT" && (
            <p>Ожидаем итоговую оценку ведущего.</p>
          )}
        </section>
      )}
      {room.role === "HOST" && round.phase === "REVEALED" && (
        <form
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
          <button disabled={final === null || !commands.actions.finalize}>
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
    <label>
      {label}{" "}
      <select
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
  error,
}: {
  snapshot: RoomSnapshot;
  connection: RoomContract["connection"];
  error: unknown;
}) {
  return (
    <details>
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
      </dl>
      <Failure error={error} />
    </details>
  );
}
