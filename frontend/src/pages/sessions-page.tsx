import { Link, useSearchParams } from "react-router";
import type { SessionFilter, SessionStatus } from "../api/sessions/sessions";
import { paths, readSessionFilter, sessionFilterSearch } from "../app/paths";
import { useSessionList } from "../hooks/sessions/useSessionList";
import { Failure, run } from "./app-controls";

const statuses: Record<SessionStatus, string> = {
  CREATED: "Подготовка",
  TASKS_IMPORTED: "Лобби",
  IN_PROGRESS: "Оценивание",
  COMPLETED: "Завершена",
};

const filters: Record<SessionFilter, string> = {
  all: "Все",
  active: "Активные",
  completed: "Завершённые",
};
export function SessionsPage() {
  const [params, setParams] = useSearchParams();
  const filter = readSessionFilter(params.toString());
  const search = sessionFilterSearch(filter);
  const list = useSessionList(filter);
  return (
    <main className="page-container">
      <section className="card">
        <div className="session-header">
          <h1 className="page-title">Мои сессии</h1>
          <Link
            className="btn btn--primary"
            to={paths.newSession + search}
            state={{ appReturnTo: paths.sessionList + search }}
          >
            Создать сессию
          </Link>
        </div>
        <div className="session-list__controls">
          <label className="form-field">
            Фильтр{" "}
            <select
              className="form-select"
              value={filter}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (
                  value === "all" ||
                  value === "active" ||
                  value === "completed"
                )
                  setParams(sessionFilterSearch(value), { replace: true });
              }}
            >
              {Object.entries(filters).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn btn--secondary"
            disabled={list.isRefreshing || list.isLoading}
            onClick={() => run(list.refresh)}
          >
            Обновить список
          </button>
        </div>
        {(list.isLoading || list.isRefreshing) && (
          <p role="status">Загружаем сессии…</p>
        )}
        <Failure error={list.error} />
        {!list.items.length && !list.error && !list.isLoading && (
          <p>Сессий пока нет.</p>
        )}
        {list.items.length > 0 && (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Название</th>
                  <th>Статус</th>
                  <th>Создана</th>
                  <th>Обновлена</th>
                  <th>Оценено</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link to={paths.session(item.id) + search}>
                        {item.name}
                      </Link>
                    </td>
                    <td>
                      <span
                        className={
                          item.status === "COMPLETED"
                            ? "badge badge--success"
                            : "badge badge--pill"
                        }
                      >
                        {statuses[item.status]}
                      </span>
                    </td>
                    <td>{new Date(item.createdAt).toLocaleString()}</td>
                    <td>{new Date(item.updatedAt).toLocaleString()}</td>
                    <td>
                      {item.estimatedTasks}/{item.totalTasks}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.hasNextPage && (
          <button
            type="button"
            className="btn btn--secondary"
            disabled={list.isLoadingMore}
            onClick={() => run(list.loadMore)}
          >
            {list.isLoadingMore ? "Загружаем…" : "Следующая страница"}
          </button>
        )}
      </section>
    </main>
  );
}
