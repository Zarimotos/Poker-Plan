using PlanningPoker.Api.Infrastructure;

namespace PlanningPoker.Api.Features.Import;

public sealed class CsvValidator
{
    private static readonly HashSet<string> Roles = ["TASK_ID", "TITLE", "FINAL_SP_TARGET", "DESCRIPTION",
        "YOUTRACK_URL", "PRIORITY", "NOTES", "TAGS", "ATTRIBUTE"];

    public CsvPreview Validate(Guid previewId, CsvDocument document, List<ColumnMapping>? mapping)
    {
        ValidateMapping(document, mapping);
        var tasks = new List<PreviewTask>();
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var row in document.Rows)
        {
            var errors = new List<RowError>();
            if (row.Values.Length != document.Headers.Length)
                errors.Add(new("row", "Число значений не совпадает с числом колонок."));
            string? GetSourceValue(string role)
            {
                var column = mapping!.SingleOrDefault(column => column.Role == role);
                return column is null || column.ColumnIndex >= row.Values.Length ? null : row.Values[column.ColumnIndex];
            }
            string? Get(string role) => GetSourceValue(role)?.Trim();
            var id = Get("TASK_ID") ?? "";
            var title = Get("TITLE") ?? "";
            void AddFieldError(string role, string field, string message)
            {
                var index = mapping!.Single(column => column.Role == role).ColumnIndex;
                errors.Add(new(field, message, document.Headers[index], index));
            }
            if (id.Length is 0 or > 200) AddFieldError("TASK_ID", "externalId", "ID должен содержать от 1 до 200 символов.");
            else if (!ids.Add(id)) AddFieldError("TASK_ID", "externalId", "Повторный ID задачи в файле.");
            if (title.Length is 0 or > 500) AddFieldError("TITLE", "title", "Заголовок должен содержать от 1 до 500 символов.");
            var description = GetSourceValue("DESCRIPTION");
            var notes = GetSourceValue("NOTES");
            if (description?.Length > 10000) AddFieldError("DESCRIPTION", "description", "Описание превышает 10000 символов.");
            if (notes?.Length > 10000) AddFieldError("NOTES", "notes", "Примечание превышает 10000 символов.");
            var url = Get("YOUTRACK_URL");
            if (!string.IsNullOrEmpty(url) && (!Uri.TryCreate(url, UriKind.Absolute, out var uri)
                || uri.Scheme is not ("http" or "https"))) AddFieldError("YOUTRACK_URL", "youtrackUrl", "Некорректная HTTP(S)-ссылка.");
            var attributes = mapping!.Where(column => column.Role == "ATTRIBUTE")
                .ToDictionary(column => column.AttributeName!, column =>
                    column.ColumnIndex < row.Values.Length ? row.Values[column.ColumnIndex] : "");
            tasks.Add(new(row.RowNumber, id, title, description, url, Get("PRIORITY"), notes,
                (Get("TAGS") ?? "").Split(';', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries),
                attributes, row.Values, errors));
        }
        var valid = tasks.Count(task => task.IsValid);
        return new(previewId, tasks.Count, valid, tasks.Count - valid, tasks,
            "Старые SP игнорируются. При будущем экспорте итоговые SP заменят значения выбранной колонки.");
    }

    private static void ValidateMapping(CsvDocument document, List<ColumnMapping>? mapping)
    {
        if (mapping is null || mapping.Any(column => column is null || !Roles.Contains(column.Role)
                || column.ColumnIndex < 0 || column.ColumnIndex >= document.Headers.Length)
            || mapping.Select(column => column.ColumnIndex).Distinct().Count() != mapping.Count)
            throw new ApiException(400, "INVALID_MAPPING", "Укажите существующие колонки и назначьте каждой не более одной роли.");
        foreach (var role in new[] { "TASK_ID", "TITLE", "FINAL_SP_TARGET" })
            if (mapping.Count(column => column.Role == role) != 1)
                throw new ApiException(400, "MISSING_REQUIRED_COLUMN", $"Укажите колонку {role}. Если колонки итоговых SP нет, добавьте её в конец CSV вручную и загрузите файл снова.");
        if (mapping.Where(column => column.Role != "ATTRIBUTE").GroupBy(column => column.Role).Any(group => group.Count() > 1)
            || mapping.Where(column => column.Role == "ATTRIBUTE").Any(column => string.IsNullOrWhiteSpace(column.AttributeName))
            || mapping.Where(column => column.Role == "ATTRIBUTE").GroupBy(column => column.AttributeName).Any(group => group.Count() > 1))
            throw new ApiException(400, "INVALID_MAPPING", "Роли и названия дополнительных характеристик не должны повторяться.");
    }
}
