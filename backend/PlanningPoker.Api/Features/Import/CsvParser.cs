using System.Text;
using Microsoft.Extensions.Options;
using Microsoft.VisualBasic.FileIO;
using PlanningPoker.Api.Infrastructure;

namespace PlanningPoker.Api.Features.Import;

public sealed class CsvParser(IOptions<CsvOptions> options)
{
    public async Task<CsvDocument> Read(IFormFile file, CancellationToken ct)
    {
        if (!string.Equals(Path.GetExtension(file.FileName), ".csv", StringComparison.OrdinalIgnoreCase))
            throw new ApiException(415, "FILE_INVALID_FORMAT", "Поддерживаются только файлы CSV.");
        if (file.Length > options.Value.MaxBytes)
            throw new ApiException(413, "FILE_TOO_LARGE", $"Размер файла не должен превышать {options.Value.MaxBytes} байт.");
        using var buffer = new MemoryStream();
        await file.CopyToAsync(buffer, ct);
        try
        {
            var text = new UTF8Encoding(false, true).GetString(buffer.ToArray()).TrimStart('\uFEFF');
            return Parse(text, ct);
        }
        catch (DecoderFallbackException)
        {
            throw new ApiException(400, "FILE_INVALID_ENCODING", "Файл должен быть в кодировке UTF-8.");
        }
    }

    public CsvDocument Parse(string text, CancellationToken ct = default)
    {
        if (text.Contains('\0'))
            throw new ApiException(400, "FILE_INVALID_FORMAT", "CSV содержит недопустимый нулевой символ.");
        // TextFieldParser skips blank physical lines as part of ReadFields.
        var lines = text.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
        using var parser = new TextFieldParser(new StringReader(text));
        parser.SetDelimiters(",");
        parser.HasFieldsEnclosedInQuotes = true;
        parser.TrimWhiteSpace = false;
        try
        {
            var headers = parser.ReadFields();
            if (headers is null) throw Empty();
            var rows = new List<CsvRow>();
            while (!parser.EndOfData)
            {
                ct.ThrowIfCancellationRequested();
                var line = checked((int)parser.LineNumber);
                while (line <= lines.Length && string.IsNullOrWhiteSpace(lines[line - 1]))
                    line++;
                var fields = parser.ReadFields();
                if (fields is not null) rows.Add(new CsvRow(line, fields));
                if (rows.Count > options.Value.MaxTasks)
                    throw new ApiException(400, "TOO_MANY_TASKS", $"Допустимо не более {options.Value.MaxTasks} задач.");
            }
            if (rows.Count == 0) throw Empty();
            return new CsvDocument(headers.Select(header => header.Trim()).ToArray(), rows);
        }
        catch (MalformedLineException)
        {
            throw new ApiException(400, "FILE_INVALID_FORMAT", "Не удалось прочитать CSV. Проверьте кавычки и разделители.");
        }
    }

    private static ApiException Empty() => new(400, "FILE_EMPTY", "Файл пустой или не содержит задач.");
}
