using System.Globalization;
using System.Text;
using System.Text.Json;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Import;

internal static class CsvExport
{
    public static byte[] Write(CsvImport import, List<SessionTask> tasks)
    {
        var document = JsonSerializer.Deserialize<CsvDocument>(import.DocumentJson)!;
        var mapping = JsonSerializer.Deserialize<List<ColumnMapping>>(import.MappingJson!)!;
        var target = mapping.Single(column => column.Role == "FINAL_SP_TARGET").ColumnIndex;
        var content = new StringBuilder();
        WriteRow(content, document.Headers, document.Delimiter);
        var next = 0;
        var source = tasks.Select(task => JsonSerializer.Deserialize<string[]>(task.SourceValuesJson)!).ToArray();
        foreach (var row in document.Rows)
        {
            // Confirmed tasks retain their source values and order, including across validator changes.
            if (next < tasks.Count && row.Values.SequenceEqual(source[next], StringComparer.Ordinal))
            {
                row.Values[target] = tasks[next].FinalStoryPoints!.Value.ToString(CultureInfo.InvariantCulture);
                next++;
            }
            WriteRow(content, row.Values, document.Delimiter);
        }
        if (next != tasks.Count)
            throw new InvalidOperationException("Не удалось сопоставить все импортированные задачи с исходным CSV.");
        return Encoding.UTF8.GetBytes(content.ToString());
    }

    private static void WriteRow(StringBuilder content, string[] fields, char delimiter)
    {
        for (var index = 0; index < fields.Length; index++)
        {
            if (index > 0) content.Append(delimiter);
            content.Append('"').Append(fields[index].Replace("\"", "\"\"")).Append('"');
        }
        content.Append("\r\n");
    }
}
