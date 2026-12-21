import {
  useHistory,
  useInvitation,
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
  const state = room.snapshot?.history;
  if (room.snapshot?.status === "IN_PROGRESS") {
    const updating = history.isPending || state?.status === "updating";
    return (
      <section className="card similar-panel">
        <h2>Исторические эталоны</h2>
        {updating ? (
          <p role="status">
            Загружаем базу…
            <progress />
          </p>
        ) : (
          <>
            {state?.status === "error" && (
              <p role="alert" className="alert alert--error">
                {state.version
                  ? "Не удалось заменить базу. Сохранена предыдущая версия."
                  : "Не удалось загрузить базу. Проверьте CSV."}
              </p>
            )}
            {state?.status === "unavailable" && (
              <p>Историческая выборка отсутствует.</p>
            )}
            {!!state?.version && room.snapshot.currentTask && (
              <SimilarPanel room={room} />
            )}
          </>
        )}
        {room.role === "HOST" && (
          <>
            <Failure error={history.error} />
            {history.rejectedReport && (
              <Report report={history.rejectedReport} />
            )}
            <CsvFileInput
              label={state?.version ? "Заменить базу…" : "Загрузить базу…"}
              hint="Колонки id, title, storyPoints."
              disabled={!history.canEdit}
              onFile={history.replace}
            />
          </>
        )}
      </section>
    );
  }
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
      {room.snapshot?.status === "COMPLETED" ? (
        <p>Сессия завершена.</p>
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
          {history.report && (state?.canDelete ?? true) && (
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

function SimilarPanel({ room }: { room: RoomContract }) {
  const similar = useSimilarTasks(room);
  return (
    <section>
      {similar.isLoading && (
        <p role="status">
          Подбираем похожие задачи…
          <progress />
        </p>
      )}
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
      {similar.data?.resultState === "unavailable" && (
        <p>Историческая выборка отсутствует.</p>
      )}
      {(similar.data?.resultState === "empty" ||
        (similar.data?.resultState === "error" &&
          !similar.data.items.length)) && <p>Совпадений нет.</p>}
      {similar.data?.resultState === "updating" && (
        <p role="status">Загружаем базу…</p>
      )}
      {similar.data &&
        ["ready", "error"].includes(similar.data.resultState) &&
        similar.data.items.length > 0 && (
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
              <td>
                {task.status === "ESTIMATED"
                  ? "Оценена"
                  : task.status === "ESTIMATING"
                    ? "Текущая"
                    : "Ожидает"}
              </td>
              <td>
                {task.finalStoryPoints === null ? (
                  "—"
                ) : (
                  <span className="badge badge--pill">
                    {task.finalStoryPoints} SP
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SummaryPanel({
  room,
  embedded = false,
}: {
  room: RoomContract;
  embedded?: boolean;
}) {
  const summary = useRoomSummary(room, true);
  return (
    <section className={embedded ? "embedded-summary" : "card"}>
      {!embedded && (
        <h2>
          {room.snapshot?.status === "COMPLETED"
            ? "Итоги сессии"
            : "Частичные итоги"}
        </h2>
      )}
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
            {embedded && (
              <span className="metric-card">
                Осталось оценить{" "}
                <strong>
                  {summary.data.totalTasks - summary.data.estimatedTasks}
                </strong>
              </span>
            )}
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
