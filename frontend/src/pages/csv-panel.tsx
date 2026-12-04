import { useBeforeUnload } from "react-router";
import { run } from "../technical/common";
import { columnRoles, useCsvImport } from "../hooks/import/useCsvImport";
import type { ColumnRole } from "../hooks/import/useCsvImport";

const labels: Record<ColumnRole, string> = {
  TASK_ID: "ID задачи",
  TITLE: "Заголовок",
  FINAL_SP_TARGET: "Колонка итоговых SP",
  DESCRIPTION: "Описание",
  YOUTRACK_URL: "Ссылка YouTrack",
  PRIORITY: "Приоритет",
  NOTES: "Примечания",
  TAGS: "Теги",
  ATTRIBUTE: "Дополнительное поле",
};

export function CsvPanel({
  sessionId,
  afterImport,
}: {
  sessionId: string;
  afterImport: () => Promise<unknown>;
}) {
  const csv = useCsvImport(sessionId);
  const preview = csv.preview;
  useBeforeUnload((event) => {
    if (csv.shouldWarnBeforeUnload) event.preventDefault();
  });
  return (
    <section className="card">
      <div style={{ marginBottom: "0.75rem" }}>
        <span className="badge badge--primary">Шаг 1 · загрузка бэклога</span>
      </div>
      <h2 style={{ margin: "0 0 0.75rem", fontSize: "1.125rem" }}>
        Импорт задач из CSV
      </h2>

      <label className="csv-dropzone">
        <span>Файл CSV</span>
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={!csv.canEdit}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void csv.upload(file).catch(() => {});
          }}
        />
        <span className="form-hint">
          Используйте разделитель, настроенный на сервере.
        </span>
      </label>

      {csv.isRestoring && (
        <p role="status">Восстанавливаем серверный черновик…</p>
      )}
      {(csv.error || csv.recovery) && (
        <button
          type="button"
          disabled={csv.isRestoring || !!csv.pending}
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
      {csv.pending && (
        <p
          role="status"
          style={{
            marginTop: "0.75rem",
            color: "var(--primary)",
            fontWeight: 500,
          }}
        >
          Обрабатываем CSV…
        </p>
      )}
      {csv.error && (
        <p role="alert" className="alert alert--error">
          {csv.error.message}
        </p>
      )}
      {csv.file && (
        <div style={{ marginTop: "1.25rem" }}>
          <p
            className="page-subtitle"
            style={{ marginBottom: "0.875rem", fontSize: "0.875rem" }}
          >
            Назначьте колонки для ID, заголовка и итоговых SP. Если колонки SP
            нет, добавьте её в исходный CSV.
          </p>
          <fieldset className="form-fieldset" disabled={!csv.canEdit}>
            <legend
              style={{
                fontWeight: 600,
                fontSize: "0.9rem",
                marginBottom: "0.5rem",
              }}
            >
              Назначение колонок
            </legend>
            {csv.file.columns.map((column) => {
              const mapped = csv.mapping.find(
                (entry) => entry.columnIndex === column.index,
              );
              const columnLabel = `${column.index + 1}. ${column.name.trim() ? column.name : "Без заголовка"}`;
              return (
                <div key={column.index} className="csv-mapping-row">
                  <label className="form-field">
                    {columnLabel}
                    <select
                      className="form-select"
                      value={mapped?.role ?? ""}
                      onChange={(event) => {
                        const role = columnRoles.find(
                          (option) => option === event.currentTarget.value,
                        );
                        const next = csv.mapping.filter(
                          (entry) => entry.columnIndex !== column.index,
                        );
                        csv.setMapping(
                          role
                            ? [...next, { columnIndex: column.index, role }]
                            : next,
                        );
                      }}
                    >
                      <option value="">Оставить без назначения</option>
                      {columnRoles.map((role) => (
                        <option key={role} value={role}>
                          {labels[role]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {mapped?.role === "ATTRIBUTE" && (
                    <label className="form-field">
                      Название поля для колонки {column.index + 1}
                      <input
                        className="form-input"
                        value={mapped.attributeName ?? ""}
                        onChange={(event) => {
                          const attributeName = event.currentTarget.value;
                          csv.setMapping(
                            csv.mapping.map((entry) =>
                              entry.columnIndex === column.index
                                ? { ...entry, attributeName }
                                : entry,
                            ),
                          );
                        }}
                      />
                    </label>
                  )}
                </div>
              );
            })}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void csv.validate().catch(() => {})}
              >
                Проверить CSV
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => void csv.cancel().catch(() => {})}
              >
                Отменить импорт
              </button>
            </div>
          </fieldset>
        </div>
      )}

      {(preview || csv.confirmationUncertain) && (
        <div
          style={{
            marginTop: "1.25rem",
            paddingTop: "1rem",
            borderTop: "1px solid var(--border-color)",
          }}
        >
          {preview && (
            <p
              style={{
                fontWeight: 600,
                fontSize: "0.9rem",
                margin: "0 0 0.5rem",
              }}
            >
              Всего строк: {preview.totalRows}. Готовы к импорту:{" "}
              {preview.validTasks}. Ошибочных: {preview.invalidRows}.
            </p>
          )}
          {preview?.warning && (
            <p
              className="alert alert--warning"
              style={{ marginBottom: "0.75rem" }}
            >
              {preview.warning}
            </p>
          )}
          <ul
            hidden={!preview}
            style={{ listStyle: "none", padding: 0, margin: "0 0 1rem" }}
          >
            {preview?.tasks.map((task) => {
              const hasErrors = task.errors.length > 0;
              return (
                <li
                  key={task.rowNumber}
                  className={
                    hasErrors
                      ? "preview-item preview-item--error"
                      : "preview-item"
                  }
                >
                  <div>
                    Строка {task.rowNumber}: <strong>{task.externalId}</strong>{" "}
                    {task.title}
                  </div>
                  {hasErrors && (
                    <ul
                      style={{ marginTop: "0.35rem", paddingLeft: "1.25rem" }}
                    >
                      {task.errors.map((error, index) => (
                        <li key={index}>
                          {error.columnIndex == null
                            ? ""
                            : `Колонка ${error.columnIndex + 1}. `}
                          {error.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          {csv.confirmationUncertain && (
            <p
              className="alert alert--warning"
              style={{ marginBottom: "0.75rem" }}
            >
              Импорт мог уже сохраниться. Повтор подтвердит тот же предпросмотр.
            </p>
          )}
          <button
            type="button"
            className="btn btn--primary btn--full"
            disabled={!csv.canConfirm}
            onClick={() =>
              run(async () => {
                await csv.confirm();
                await afterImport();
              })
            }
          >
            {csv.confirmationUncertain
              ? "Повторить подтверждение"
              : "Подтвердить импорт"}
          </button>
        </div>
      )}
    </section>
  );
}
