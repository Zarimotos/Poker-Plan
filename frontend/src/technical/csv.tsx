import { useBeforeUnload } from "react-router";
import { columnRoles, useCsvImport } from "../hooks/import/useCsvImport";
import type { ColumnRole } from "../hooks/import/useCsvImport";
import { Failure, run } from "./common";

const label: Record<ColumnRole, string> = {
  TASK_ID: "ID задачи",
  TITLE: "Заголовок",
  FINAL_SP_TARGET: "Итоговые SP",
  DESCRIPTION: "Описание",
  YOUTRACK_URL: "Ссылка",
  PRIORITY: "Приоритет",
  NOTES: "Примечания",
  TAGS: "Теги",
  ATTRIBUTE: "Дополнительное поле",
};

export function TechnicalCsv({
  sessionId,
  afterImport,
}: {
  sessionId: string;
  afterImport(): Promise<unknown>;
}) {
  const csv = useCsvImport(sessionId);
  useBeforeUnload((event) => {
    if (csv.shouldWarnBeforeUnload) event.preventDefault();
  });
  return (
    <section>
      <h2>Импорт очереди CSV</h2>
      <p>
        Укажите колонки ID, заголовка и итоговых SP. Разделитель установлен на
        сервере.
      </p>
      <label>
        Файл очереди{" "}
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={!csv.canEdit}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) run(() => csv.upload(file));
          }}
        />
      </label>
      {csv.pending && <p role="status">Обрабатываем CSV ({csv.pending})…</p>}
      {csv.isRestoring && <p role="status">Проверяем черновик на сервере…</p>}
      <Failure error={csv.error} />
      {csv.error?.code === "STALE_PREVIEW" && csv.file && (
        <p>Проверьте текущую разметку и предпросмотр перед подтверждением.</p>
      )}
      {(csv.error || csv.recovery) && (
        <button
          disabled={!!csv.pending || csv.isRestoring}
          onClick={() =>
            run(async () => {
              await csv.refreshDraft();
              await afterImport();
            })
          }
        >
          Перечитать черновик
        </button>
      )}
      {csv.file && (
        <>
          <p>
            {csv.file.fileName} · строк {csv.file.totalRows} · разделитель{" "}
            {csv.file.delimiter}
          </p>
          <fieldset disabled={!csv.canEdit}>
            <legend>Разметка колонок</legend>
            {csv.file.columns.map((column) => {
              const saved = csv.mapping.find(
                (entry) => entry.columnIndex === column.index,
              );
              const change = (
                role: ColumnRole | undefined,
                attributeName?: string,
              ) => {
                const rest = csv.mapping.filter(
                  (entry) => entry.columnIndex !== column.index,
                );
                csv.setMapping(
                  role
                    ? [
                        ...rest,
                        { columnIndex: column.index, role, attributeName },
                      ]
                    : rest,
                );
              };
              return (
                <div key={column.index}>
                  <label>
                    {column.name || "Пустая колонка"} ({column.index + 1}){" "}
                    <select
                      value={saved?.role ?? ""}
                      onChange={(event) =>
                        change(
                          columnRoles.find(
                            (role) => role === event.currentTarget.value,
                          ),
                        )
                      }
                    >
                      <option value="">Пропустить</option>
                      {columnRoles.map((role) => (
                        <option key={role} value={role}>
                          {label[role]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {saved?.role === "ATTRIBUTE" && (
                    <label>
                      Имя поля{" "}
                      <input
                        value={saved.attributeName ?? ""}
                        onChange={(event) =>
                          change("ATTRIBUTE", event.currentTarget.value)
                        }
                      />
                    </label>
                  )}
                </div>
              );
            })}
            <button onClick={() => run(csv.validate)}>
              Проверить разметку
            </button>
            <button onClick={() => run(csv.cancel)}>Отменить черновик</button>
          </fieldset>
        </>
      )}
      {csv.preview && (
        <section>
          <h3>Предпросмотр импорта</h3>
          <p>
            Пригодных строк {csv.preview.validTasks}. Отклонено{" "}
            {csv.preview.invalidRows}.
          </p>
          {csv.preview.warning && <p>{csv.preview.warning}</p>}
          <table>
            <thead>
              <tr>
                <th>Строка</th>
                <th>ID</th>
                <th>Название</th>
                <th>Результат проверки</th>
              </tr>
            </thead>
            <tbody>
              {csv.preview.tasks.map((task) => (
                <tr key={task.rowNumber}>
                  <td>{task.rowNumber}</td>
                  <td>{task.externalId}</td>
                  <td>{task.title}</td>
                  <td>
                    {task.isValid
                      ? "Готова"
                      : task.errors
                          .map((error) => `${error.field} — ${error.message}`)
                          .join(", ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {(csv.preview || csv.confirmationUncertain) && (
        <button
          disabled={!csv.canConfirm}
          onClick={() =>
            run(async () => {
              await csv.confirm();
              await afterImport();
            })
          }
        >
          {csv.confirmationUncertain
            ? "Восстановить подтверждение"
            : "Подтвердить импорт"}
        </button>
      )}
    </section>
  );
}
