import {
  useHistory,
  useInvitation,
  useRoomQueue,
  useRoomSummary,
  useSimilarTasks,
} from "../hooks/collaboration/useRoomResources";
import type { RoomContract } from "../hooks/collaboration/useRoom";
import type { HistoryReport } from "../api/history/history";
import type { SessionTask } from "../api/sessions/workflow";
import { CopyField, Failure, run } from "./common";

export function InvitationPanel({ room }: { room: RoomContract }) {
  const invitation = useInvitation(room);
  return (
    <section>
      <h2>Приглашение</h2>
      <button
        disabled={!invitation.canCreate}
        onClick={() => run(invitation.create)}
      >
        {invitation.isPending ? "Получаем…" : "Получить приглашение"}
      </button>
      <Failure error={invitation.error} />
      {invitation.invitation && (
        <>
          <CopyField label="Короткий код" value={invitation.invitation.code} />
          <CopyField
            label="Ссылка приглашения"
            value={invitation.invitation.url}
          />
        </>
      )}
    </section>
  );
}

function Report({ report }: { report: HistoryReport }) {
  return (
    <>
      <p>
        {report.fileName} · строк {report.totalRows} · принято{" "}
        {report.acceptedRows} · отклонено {report.rejectedRows}
      </p>
      {report.errors.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Строка</th>
              <th>Поле</th>
              <th>Код</th>
              <th>Сообщение</th>
            </tr>
          </thead>
          <tbody>
            {report.errors.map((row, index) => (
              <tr key={index}>
                <td>{row.rowNumber}</td>
                <td>{row.field}</td>
                <td>{row.code}</td>
                <td>{row.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

export function HistoryPanel({ room }: { room: RoomContract }) {
  const history = useHistory(room);
  return (
    <section>
      <h2>Историческая выборка</h2>
      {history.isLoading && <p role="status">Загружаем отчёт…</p>}
      {history.report === null && <p>Историческая выборка отсутствует.</p>}
      {history.report && <Report report={history.report} />}
      {history.rejectedReport && (
        <>
          <h3>Отчёт отклонённого файла</h3>
          <Report report={history.rejectedReport} />
        </>
      )}
      <Failure error={history.error} />
      <button
        disabled={history.isRefreshing || history.isPending}
        onClick={() => run(history.refresh)}
      >
        Обновить отчёт
      </button>
      {history.isPending && <p role="status">Сохраняем историю…</p>}
      {room.snapshot?.status === "IN_PROGRESS" ||
      room.snapshot?.status === "COMPLETED" ? (
        <p>Историческая выборка зафиксирована с началом оценки.</p>
      ) : (
        <>
          <p>
            Обязательные колонки id, title, storyPoints. Дополнительные
            description, url, tags.
          </p>
          <label>
            {history.report ? "Заменить исторический CSV" : "Исторический CSV"}
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={!history.canEdit}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) run(() => history.replace(file));
              }}
            />
          </label>
          {history.report && (
            <button
              disabled={!history.canEdit}
              onClick={() => run(history.remove)}
            >
              Удалить выборку
            </button>
          )}
        </>
      )}
    </section>
  );
}

function safeLink(value: string | null) {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

export function SimilarPanel({ room }: { room: RoomContract }) {
  const similar = useSimilarTasks(room);
  return (
    <section>
      <h2>Исторические эталоны</h2>
      {similar.isLoading && <p role="status">Ищем эталоны…</p>}
      {similar.error && (
        <>
          <Failure error={similar.error} />
          <button onClick={() => run(similar.refresh)}>Повторить поиск</button>
        </>
      )}
      {similar.data?.status === "unavailable" && (
        <p>Историческая выборка отсутствует.</p>
      )}
      {similar.data?.status === "ready" && similar.data.items.length === 0 && (
        <p>Совпадений нет.</p>
      )}
      {similar.data?.status === "ready" && similar.data.items.length > 0 && (
        <ul>
          {similar.data.items.map((item) => {
            const link = safeLink(item.url);
            return (
              <li key={item.id}>
                <strong>
                  {item.id} · {item.title}
                </strong>{" "}
                · {item.storyPoints} SP
                {item.description && <p>{item.description}</p>}
                {link && (
                  <a href={link} target="_blank" rel="noreferrer">
                    Открыть задачу
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function TaskTable({ tasks }: { tasks: SessionTask[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>ID</th>
          <th>Задача</th>
          <th>Статус</th>
          <th>Итоговые SP</th>
        </tr>
      </thead>
      <tbody>
        {tasks.map((task) => (
          <tr key={task.id}>
            <td>{task.externalId}</td>
            <td>{task.title}</td>
            <td>{task.status}</td>
            <td>{task.finalStoryPoints ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function QueuePanel({ room }: { room: RoomContract }) {
  const queue = useRoomQueue(room);
  return (
    <section>
      <h2>Очередь задач</h2>
      {queue.isLoading && <p role="status">Загружаем очередь…</p>}
      {queue.error && (
        <>
          <Failure error={queue.error} />
          <button onClick={() => run(queue.refresh)}>Повторить</button>
        </>
      )}
      {queue.data && <TaskTable tasks={queue.data.tasks} />}
    </section>
  );
}

export function SummaryPanel({ room }: { room: RoomContract }) {
  const summary = useRoomSummary(room, true);
  return (
    <section>
      <h2>
        {room.snapshot?.status === "COMPLETED"
          ? "Итоги сессии"
          : "Частичные итоги"}
      </h2>
      {!summary.allowed && <p>Сводка пока недоступна.</p>}
      {summary.isLoading && <p role="status">Загружаем сводку…</p>}
      {summary.error && (
        <>
          <Failure error={summary.error} />
          <button onClick={() => run(summary.refresh)}>Повторить</button>
        </>
      )}
      {summary.data && (
        <>
          <p>
            Оценено {summary.data.estimatedTasks} из {summary.data.totalTasks}.
            Сумма {summary.data.totalStoryPoints} SP.
          </p>
          <TaskTable tasks={summary.data.tasks} />
        </>
      )}
      {room.role === "HOST" && room.snapshot?.status === "COMPLETED" && (
        <button
          disabled={!summary.canExport}
          onClick={() => run(summary.exportCsv)}
        >
          {summary.isExporting ? "Скачиваем…" : "Скачать CSV"}
        </button>
      )}
      <Failure error={summary.exportError} />
    </section>
  );
}
