import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  workflowApi,
  type TaskField,
  type TaskTemplate,
} from "../api/sessions/workflow";
import type { RoomContract } from "../hooks/collaboration/useRoom";
import { useRoomMutation } from "../hooks/collaboration/useRoomMutation";
import { useRoomQueue } from "../hooks/collaboration/useRoomResources";
import { Failure, run } from "./app-controls";

export function Dialog({
  title,
  children,
  close,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="card managed-dialog"
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}

type Operation = (token: string, id: string) => Promise<{ revision: number }>;
function useQueueChange(room: RoomContract) {
  return useRoomMutation(room, async (operation: Operation) => {
    try {
      const result = await room.request(operation);
      room.expectRevision(result.revision);
    } catch (error) {
      await room.refresh().catch(() => {});
      throw error;
    }
    await room.refresh();
  });
}

const labels: Record<string, string> = {
  TASK_ID: "ID задачи",
  TITLE: "Название",
  DESCRIPTION: "Описание",
  YOUTRACK_URL: "Ссылка",
  PRIORITY: "Приоритет",
  NOTES: "Заметки",
  TAGS: "Теги",
};

function TaskForm({
  template,
  room,
  close,
}: {
  template: TaskTemplate;
  room: RoomContract;
  close: () => void;
}) {
  const change = useQueueChange(room);
  const lock = useRef(false);
  const retry = useRef<{ payload: string; key: string } | null>(null);
  const [error, setError] = useState("");
  const columns = template.headers
    .map((header, columnIndex) => ({
      header,
      columnIndex,
      role: template.mapping.find((m) => m.columnIndex === columnIndex)?.role,
    }))
    .filter((c) => c.role !== "FINAL_SP_TARGET");
  async function submit(data: FormData) {
    if (lock.current || !room.fresh || !room.current()?.queue?.canAddTask)
      return;
    const fields: TaskField[] = columns.map(({ columnIndex }) => ({
      columnIndex,
      value: String(data.get(String(columnIndex)) ?? ""),
    }));
    const payload = JSON.stringify(fields);
    const repeated = retry.current?.payload === payload;
    for (const { role, columnIndex } of columns) {
      const value = String(data.get(String(columnIndex))).trim();
      if (role === "TASK_ID" && !value) return setError("Укажите ID");
      if (role === "TITLE" && !value) return setError("Введите название");
      if (role === "YOUTRACK_URL" && value && !/^https?:\/\//i.test(value))
        return setError("Введите ссылку HTTP или HTTPS.");
      if (
        role === "TASK_ID" &&
        !repeated &&
        room.current()?.tasks?.some((t) => t.externalId === value)
      )
        return setError("Задача с таким ID уже есть в очереди.");
    }
    setError("");
    const key =
      repeated && retry.current ? retry.current.key : crypto.randomUUID();
    retry.current = { payload, key };
    lock.current = true;
    try {
      await change.mutateAsync((token, id) =>
        workflowApi.add(token, id, fields, key),
      );
      close();
    } finally {
      lock.current = false;
    }
  }
  return (
    <Dialog title="Добавить задачу" close={close} busy={change.isPending}>
      <p>
        {template.source === "standard" ? "Стандартный шаблон" : "Поля из CSV"}{" "}
        · * Обязательные поля
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          run(() => submit(data));
        }}
      >
        <fieldset disabled={change.isPending} className="task-fields">
          {columns.map(({ header, columnIndex, role }) => {
            const required = role === "TASK_ID" || role === "TITLE";
            const multiline = role === "DESCRIPTION" || role === "NOTES";
            const name =
              template.source === "standard" && role ? labels[role] : header;
            return (
              <label key={columnIndex} className="form-field">
                {name || "Колонка " + (columnIndex + 1)}
                {required ? " *" : ""}
                {multiline ? (
                  <textarea
                    className="form-input"
                    name={String(columnIndex)}
                    maxLength={10000}
                  />
                ) : (
                  <input
                    className="form-input"
                    name={String(columnIndex)}
                    required={required}
                    maxLength={
                      role === "TASK_ID"
                        ? 200
                        : role === "TITLE"
                          ? 500
                          : undefined
                    }
                    type={role === "YOUTRACK_URL" ? "url" : "text"}
                  />
                )}
              </label>
            );
          })}
        </fieldset>
        <p className="form-hint">
          Итоговые SP определит команда после голосования.
        </p>
        {error ? <p role="alert">{error}</p> : <Failure error={change.error} />}
        <div className="room-actions">
          <button
            type="button"
            className="btn btn--secondary"
            disabled={change.isPending}
            onClick={close}
          >
            Отмена
          </button>
          <button
            className="btn btn--primary"
            disabled={!room.fresh || change.isPending}
          >
            {change.isPending ? "Сохраняем…" : "Добавить задачу"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function QueuePanel({
  room,
  inline = false,
}: {
  room: RoomContract;
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [skip, setSkip] = useState<{ id: string; revision: number } | null>(
    null,
  );
  const change = useQueueChange(room);
  const template = useRoomQueue(room);
  const snapshot = room.snapshot;
  if (!snapshot?.queue) return null;
  const { queue, tasks = [], revision, currentTask } = snapshot;
  const waiting = tasks.filter((t) => t.status === "PENDING").map((t) => t.id);
  const positions = new Map(waiting.map((id, index) => [id, index]));
  const disabled = !room.fresh || change.isPending;
  const host = room.role === "HOST";
  function move(index: number, offset: number) {
    const ids = waiting.slice();
    ids.splice(index + offset, 0, ...ids.splice(index, 1));
    run(() =>
      change.mutateAsync((token, id) =>
        workflowApi.reorder(token, id, ids, revision),
      ),
    );
  }
  const controls = (
    <div className="room-actions">
      {host && queue.canAddTask && (
        <button
          className="btn btn--secondary"
          disabled={disabled || !template.data?.template}
          onClick={() => setAdding(true)}
        >
          {queue.state === "empty"
            ? "Добавить первую задачу"
            : "Добавить задачу"}
        </button>
      )}
      {host && queue.canSkip && currentTask && (
        <button
          className="btn btn--ghost"
          disabled={disabled}
          onClick={() => setSkip({ id: currentTask.id, revision })}
        >
          Пропустить задачу
        </button>
      )}
      {template.error && (
        <>
          <Failure error={template.error} />
          <button
            className="btn btn--ghost"
            onClick={() => run(template.refresh)}
          >
            Повторить загрузку шаблона
          </button>
        </>
      )}
      <Failure error={change.error} />
    </div>
  );
  const list = (
    <ol className="task-list managed-list">
      {tasks.map((task) => {
        const index = positions.get(task.id) ?? -1;
        return (
          <li key={task.id} className="task-list__item">
            <div>
              <strong>{task.externalId}</strong> · {task.title}
              <div className="form-hint">
                {task.status === "ESTIMATING"
                  ? "Текущая"
                  : task.status === "ESTIMATED"
                    ? "Оценена"
                    : "Ожидает"}
                {task.wasSkipped ? " · Пропускалась ранее" : ""}
              </div>
            </div>
            {task.finalStoryPoints !== null && (
              <span className="badge badge--pill">
                {task.finalStoryPoints} SP
              </span>
            )}
            {host && queue.canReorder && index >= 0 && (
              <div className="move-task">
                {[-1, 1].map((offset) => (
                  <button
                    key={offset}
                    className="btn btn--ghost"
                    aria-label={
                      task.externalId + (offset < 0 ? " вверх" : " вниз")
                    }
                    disabled={disabled || !waiting[index + offset]}
                    onClick={() => move(index, offset)}
                  >
                    {offset < 0 ? "↑" : "↓"}
                  </button>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
  return (
    <>
      {inline ? (
        <section className="card">
          <h2>Очередь задач</h2>
          {list}
          {controls}
        </section>
      ) : open ? (
        <Dialog title="Очередь задач" close={() => setOpen(false)}>
          {list}
          {controls}
          <button className="btn btn--secondary" onClick={() => setOpen(false)}>
            Вернуться к оценке
          </button>
        </Dialog>
      ) : (
        <>
          {tasks.length > 0 && (
            <button
              className="btn btn--secondary"
              onClick={() => setOpen(true)}
            >
              Очередь задач ({tasks.length})
            </button>
          )}
          {controls}
        </>
      )}
      {adding && queue.canAddTask && template.data?.template && (
        <TaskForm
          template={template.data.template}
          room={room}
          close={() => setAdding(false)}
        />
      )}
      {skip && (
        <Dialog title="Пропустить задачу?" close={() => setSkip(null)}>
          <p>
            {skip.revision !== revision
              ? "Состояние изменилось. Проверьте очередь заново."
              : "Задача перейдёт в конец очереди. Голоса этого раунда будут сброшены. Итоговые оценки сохранятся."}
          </p>
          <div className="room-actions">
            <button
              className="btn btn--secondary"
              onClick={() => setSkip(null)}
            >
              Отмена
            </button>
            <button
              className="btn btn--primary"
              disabled={
                disabled || !queue.canSkip || skip.revision !== revision
              }
              onClick={() => {
                setSkip(null);
                setOpen(false);
                run(() =>
                  change.mutateAsync((token, id) =>
                    workflowApi.skip(token, id, skip.id, skip.revision),
                  ),
                );
              }}
            >
              Пропустить
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
