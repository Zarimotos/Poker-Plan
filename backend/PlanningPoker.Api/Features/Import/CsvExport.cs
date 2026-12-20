using System.Globalization;
using System.Text;
using System.Text.Json;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Features.Import;

internal static class CsvExport
{
    public static byte[] Write(TaskTemplate template, List<SessionTask> tasks)
    {
        var document = template.Document;
        var target = template.PointsIndex;
        var content = new StringBuilder();
        WriteRow(content, document.Headers, document.Delimiter);
        var next = 0;
        var source = tasks.Select(task => JsonSerializer.Deserialize<string[]>(task.SourceValuesJson)!).ToArray();
        foreach (var row in document.Rows)
        {
            // Confirmed tasks retain their source values and order, including across validator changes.
            if (next < tasks.Count && !tasks[next].IsManual && row.Values.SequenceEqual(source[next], StringComparer.Ordinal))
            {
                row.Values[target] = tasks[next].FinalStoryPoints!.Value.ToString(CultureInfo.InvariantCulture);
                next++;
            }
            WriteRow(content, row.Values, document.Delimiter);
        }
        for (; next < tasks.Count; next++)
        {
            if (!tasks[next].IsManual)
                throw new InvalidOperationException("Не удалось сопоставить все импортированные задачи с исходным CSV.");
            source[next][target] = tasks[next].FinalStoryPoints!.Value.ToString(CultureInfo.InvariantCulture);
            WriteRow(content, source[next], document.Delimiter);
        }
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
