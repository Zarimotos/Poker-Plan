import { Link } from "react-router";
import type { SessionTask } from "../api/sessions/workflow";
import { paths } from "../app/paths";
import type { RoomContract } from "../hooks/collaboration/useRoom";
import type { useRoomCommands } from "../hooks/collaboration/useRoomCommands";
import { useRoomQueue } from "../hooks/collaboration/useRoomResources";
import { Failure, run } from "../technical/common";
import { HistoryPanel, InvitationPanel } from "../technical/resources";
import { CsvPanel } from "./csv-panel";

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
  room,
  commands,
  search,
}: {
  room: RoomContract;
  commands: ReturnType<typeof useRoomCommands>;
  search: string;
}) {
  const snapshot = room.snapshot;
  const queue = useRoomQueue(room);
  if (!snapshot) return null;
  const { sessionId, status } = snapshot;
  return (
    <div className="lobby-grid lobby-grid--with-csv">
      <div>
        {status === "CREATED" ? (
          <CsvPanel sessionId={sessionId} afterImport={room.refresh} />
        ) : (
          <section className="card">
            <h2>Очередь задач</h2>
            {queue.isLoading && <p role="status">Загружаем очередь…</p>}
            {queue.error && (
              <>
                <Failure error={queue.error} />
                <button
                  className="btn btn--secondary"
                  onClick={() => run(queue.refresh)}
                >
                  Обновить очередь
                </button>
              </>
            )}
            {queue.data && <Tasks tasks={queue.data.tasks} />}
          </section>
        )}
        <nav className="room-actions" aria-label="Действия сессии">
          <Link
            to={paths.summary(sessionId) + search}
            state={{ appReturnTo: paths.session(sessionId) + search }}
            className="btn btn--secondary"
          >
            Посмотреть итоги
          </Link>
          {status === "TASKS_IMPORTED" && (
            <button
              type="button"
              className="btn btn--primary"
              disabled={!commands.actions.start}
              onClick={() => run(commands.start)}
            >
              Начать оценивание
            </button>
          )}
        </nav>
      </div>
      <aside className="room-sidebar">
        <InvitationPanel room={room} />
        <HistoryPanel room={room} />
      </aside>
    </div>
  );
}
