import { Link } from "react-router";
import { useState } from "react";
import { paths } from "../app/paths";
import type { RoomContract } from "../hooks/collaboration/useRoom";
import type { useRoomCommands } from "../hooks/collaboration/useRoomCommands";
import { Dialog, QueuePanel } from "./managed-queue";
import { run } from "./app-controls";
import { HistoryPanel, InvitationPanel } from "./room-panels";
import { CsvPanel } from "./csv-panel";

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
  const [confirm, setConfirm] = useState(false);
  if (!snapshot) return null;
  const { sessionId, status } = snapshot;
  return (
    <div className="lobby-grid lobby-grid--with-csv">
      <div>
        {status === "CREATED" ? (
          <CsvPanel sessionId={sessionId} afterImport={room.refresh} />
        ) : (
          <QueuePanel room={room} inline />
        )}
        <nav className="room-actions" aria-label="Действия сессии">
          <Link
            to={paths.summary(sessionId) + search}
            state={{ appReturnTo: paths.session(sessionId) + search }}
            className="btn btn--secondary"
          >
            Посмотреть итоги
          </Link>
          {status === "CREATED" && snapshot.queue?.canStart && (
            <>
              <button
                className="btn btn--primary"
                disabled={!commands.actions.start}
                onClick={() => setConfirm(true)}
              >
                Начать без файла
              </button>
              {confirm && (
                <Dialog
                  title="Начать без файла?"
                  close={() => setConfirm(false)}
                >
                  <p>
                    Очередь будет пустой. Задачи нужно будет добавлять вручную.
                    Импорт очереди станет недоступен. Результаты можно будет
                    выгрузить в стандартном формате CSV.
                  </p>
                  <div className="room-actions">
                    <button
                      className="btn btn--secondary"
                      onClick={() => setConfirm(false)}
                    >
                      Отмена
                    </button>
                    <button
                      className="btn btn--primary"
                      disabled={!commands.actions.start}
                      onClick={() => {
                        setConfirm(false);
                        run(commands.start);
                      }}
                    >
                      Начать оценивание
                    </button>
                  </div>
                </Dialog>
              )}
            </>
          )}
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
