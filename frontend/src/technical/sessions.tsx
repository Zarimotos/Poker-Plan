import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import type { SessionFilter } from "../api/sessions/sessions";
import { paths } from "../app/paths";
import { useAuth } from "../hooks/auth/useAuth";
import { useCreateSession } from "../hooks/sessions/useCreateSession";
import { useSessionList } from "../hooks/sessions/useSessionList";
import { Failure, run, TechnicalNav, TechnicalPage } from "./common";

const filters: Record<SessionFilter, string> = {
  all: "Все",
  active: "Активные",
  completed: "Завершённые",
};
export function TechnicalSessions() {
  const [filter, setFilter] = useState<SessionFilter>("all");
  const list = useSessionList(filter);
  const auth = useAuth();
  return (
    <TechnicalPage>
      <TechnicalNav />
      <h1>Сессии</h1>
      <p>
        {auth.user?.displayName}{" "}
        <button type="button" onClick={auth.logout}>
          Выйти
        </button>
      </p>
      <CreateSession />
      <section>
        <h2>Мои сессии</h2>
        <label>
          Фильтр{" "}
          <select
            value={filter}
            onChange={(event) => {
              const value = event.currentTarget.value;
              if (
                value === "all" ||
                value === "active" ||
                value === "completed"
              )
                setFilter(value);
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
          disabled={list.isRefreshing || list.isLoading}
          onClick={() => run(list.refresh)}
        >
          Обновить список
        </button>
        {(list.isLoading || list.isRefreshing) && (
          <p role="status">Загружаем сессии…</p>
        )}
        <Failure error={list.error} />
        {!list.items.length && !list.error && !list.isLoading && (
          <p>Сессий пока нет.</p>
        )}
        {list.items.length > 0 && (
          <table>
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
                    <Link to={paths.t1Room(item.id)}>{item.name}</Link>
                  </td>
                  <td>{item.status}</td>
                  <td>{new Date(item.createdAt).toLocaleString()}</td>
                  <td>{new Date(item.updatedAt).toLocaleString()}</td>
                  <td>
                    {item.estimatedTasks}/{item.totalTasks}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {list.hasNextPage && (
          <button
            disabled={list.isLoadingMore}
            onClick={() => run(list.loadMore)}
          >
            {list.isLoadingMore ? "Загружаем…" : "Следующая страница"}
          </button>
        )}
      </section>
    </TechnicalPage>
  );
}

function CreateSession() {
  const form = useForm<{ name: string }>();
  const create = useCreateSession();
  const nav = useNavigate();
  const enter = async (request: ReturnType<typeof create.createSession>) =>
    nav(paths.t1Room((await request).id));
  return (
    <section>
      <h2>Новая сессия</h2>
      {create.pendingCreation ? (
        <>
          <p>Незавершённая попытка создания «{create.pendingCreation.name}».</p>
          <button
            disabled={create.isPending}
            onClick={() => run(() => enter(create.retryCreation()))}
          >
            Восстановить создание
          </button>
          <button disabled={create.isPending} onClick={create.discardCreation}>
            Отказаться от попытки
          </button>
        </>
      ) : (
        <form
          onSubmit={form.handleSubmit(({ name }) =>
            run(() => enter(create.createSession(name))),
          )}
        >
          <label>
            Название сессии{" "}
            <input required maxLength={100} {...form.register("name")} />
          </label>
          <button disabled={create.isPending}>Создать сессию</button>
        </form>
      )}
      {create.isPending && <p role="status">Создаём сессию…</p>}
      <Failure error={create.error} />
    </section>
  );
}
