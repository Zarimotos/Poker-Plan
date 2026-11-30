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

export function CsvPanel({ sessionId }: { sessionId: string }) {
  const csv = useCsvImport(sessionId);
  return (
    <section>
      <h2>Импорт задач из CSV</h2>
      <label>
        Файл CSV
        <input
          key={csv.file?.previewId ?? csv.stage}
          type="file"
          accept=".csv,text/csv"
          disabled={!csv.canEdit}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void csv.upload(file).catch(() => {});
          }}
        />
      </label>
      {csv.pending && <p role="status">Обрабатываем CSV…</p>}
      {csv.error && <p role="alert">{csv.error.message}</p>}
      {csv.file && (
        <>
          <p>
            Назначьте колонки для ID, заголовка и итоговых SP. Если колонки SP
            нет, добавьте её в исходный CSV.
          </p>
          <fieldset disabled={!csv.canEdit}>
            <legend>Назначение колонок</legend>
            {csv.file.columns.map((column) => {
              const mapped = csv.mapping.find(
                (entry) => entry.columnIndex === column.index,
              );
              const columnLabel = `${column.index + 1}. ${column.name || "Без заголовка"}`;
              return (
                <div key={column.index}>
                  <label>
                    {columnLabel}
                    <select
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
                    <label>
                      Название поля для колонки {column.index + 1}
                      <input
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
            <button onClick={() => void csv.validate().catch(() => {})}>
              Проверить CSV
            </button>
            <button onClick={() => void csv.cancel().catch(() => {})}>
              Отменить импорт
            </button>
          </fieldset>
        </>
      )}
      {csv.preview && (
        <>
          <p>
            Всего строк: {csv.preview.totalRows}. Готовы к импорту:{" "}
            {csv.preview.validTasks}. Ошибочных: {csv.preview.invalidRows}.
          </p>
          <p>{csv.preview.warning}</p>
          <ul>
            {csv.preview.tasks.map((task) => (
              <li key={task.rowNumber}>
                Строка {task.rowNumber}: {task.externalId} {task.title}
                {task.errors.length > 0 && (
                  <ul>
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
            ))}
          </ul>
          {csv.confirmationUncertain && (
            <p>
              Импорт мог уже сохраниться. Повтор подтвердит тот же предпросмотр.
            </p>
          )}
          <button
            disabled={!csv.canConfirm}
            onClick={() => void csv.confirm().catch(() => {})}
          >
            {csv.confirmationUncertain
              ? "Повторить подтверждение"
              : "Подтвердить импорт"}
          </button>
        </>
      )}
    </section>
  );
}
