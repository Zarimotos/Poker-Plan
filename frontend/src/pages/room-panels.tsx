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
import { CopyField, Failure, run } from "./app-controls";
import { CsvFileInput } from "./csv-file-input";

export function InvitationPanel({ room }: { room: RoomContract }) {
  const invitation = useInvitation(room);
  return (
    <section className="card">
      <h2>Приглашение</h2>
      <button
        type="button"
        className="btn btn--secondary"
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
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Строка</th>
                <th>Поле</th>
                <th>Сообщение</th>
              </tr>
            </thead>
            <tbody>
              {report.errors.map((row, index) => (
                <tr key={index}>
                  <td>{row.rowNumber}</td>
                  <td>
                    {row.field}
                    <code className="report-code">{row.code}</code>
                  </td>
                  <td>{row.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function HistoryPanel({ room }: { room: RoomContract }) {
  const history = useHistory(room);
  return (
    <section className="card">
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
        type="button"
        className="btn btn--secondary"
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
          <CsvFileInput
            className="history-file"
            label={
              history.report ? "Заменить исторический CSV" : "Исторический CSV"
            }
            disabled={!history.canEdit}
            onFile={history.replace}
          />
          {history.report && (
            <button
              type="button"
              className="btn btn--secondary"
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
    <section className="similar-panel">
      <h2>Исторические эталоны</h2>
      {similar.isLoading && <p role="status">Ищем эталоны…</p>}
      {similar.error && (
        <>
          <Failure error={similar.error} />
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => run(similar.refresh)}
          >
            Повторить поиск
          </button>
        </>
      )}
      {similar.data?.status === "unavailable" && (
        <p>Историческая выборка отсутствует.</p>
      )}
      {similar.data?.status === "ready" && similar.data.items.length === 0 && (
        <p>Совпадений нет.</p>
      )}
      {similar.data?.status === "ready" && similar.data.items.length > 0 && (
        <ul className="reference-list">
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
    <div className="table-scroll">
      <table className="data-table">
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
    </div>
  );
}

export function QueuePanel({ room }: { room: RoomContract }) {
  const queue = useRoomQueue(room);
  return (
    <section className="card">
      <h2>Очередь задач</h2>
      {queue.isLoading && <p role="status">Загружаем очередь…</p>}
      {queue.error && (
        <>
          <Failure error={queue.error} />
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => run(queue.refresh)}
          >
            Повторить
          </button>
        </>
      )}
      {queue.data && <TaskTable tasks={queue.data.tasks} />}
    </section>
  );
}

export function SummaryPanel({ room }: { room: RoomContract }) {
  const summary = useRoomSummary(room, true);
  return (
    <section className="card">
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
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => run(summary.refresh)}
          >
            Повторить
          </button>
        </>
      )}
      {summary.data && (
        <>
          <p className="summary-metrics">
            <span className="metric-card">
              Оценено <strong>{summary.data.estimatedTasks}</strong> из{" "}
              {summary.data.totalTasks}.
            </span>{" "}
            <span className="metric-card">
              Сумма <strong>{summary.data.totalStoryPoints}</strong> SP.
            </span>
          </p>
          <TaskTable tasks={summary.data.tasks} />
        </>
      )}
      {room.role === "HOST" && room.snapshot?.status === "COMPLETED" && (
        <button
          type="button"
          className="btn btn--secondary"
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
