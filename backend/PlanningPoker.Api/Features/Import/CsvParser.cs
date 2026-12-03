using System.Text;
using Microsoft.Extensions.Options;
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
            var text = new UTF8Encoding(false, true).GetString(buffer.ToArray());
            if (text.StartsWith('\uFEFF'))
                text = text[1..];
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
        var delimiter = options.Value.Delimiter;
        string[]? headers = null;
        var rows = new List<CsvRow>();
        var position = 0;
        var line = 1;
        while (position < text.Length)
        {
            ct.ThrowIfCancellationRequested();
            var firstContent = SkipInlineWhitespace(text, position);
            if (firstContent == text.Length) break;
            if (IsLineEnding(text[firstContent]))
            {
                position = firstContent + LineEndingLength(text, firstContent);
                line++;
                continue;
            }

            var rowNumber = line;
            var fields = new List<string>();
            while (true)
            {
                ct.ThrowIfCancellationRequested();
                fields.Add(ReadField(text, delimiter, ref position, ref line));
                if (position == text.Length || text[position] != delimiter) break;
                position++;
            }
            if (position < text.Length)
            {
                position += LineEndingLength(text, position);
                line++;
            }

            if (headers is null)
                headers = fields.ToArray();
            else
                rows.Add(new CsvRow(rowNumber, fields.ToArray()));
            if (rows.Count > options.Value.MaxTasks)
                throw new ApiException(400, "TOO_MANY_TASKS", $"Допустимо не более {options.Value.MaxTasks} задач.");
        }

        if (headers is null || rows.Count == 0) throw Empty();
        return new CsvDocument(headers, rows, delimiter);
    }

    private static string ReadField(string text, char delimiter, ref int position, ref int line)
    {
        var firstContent = SkipInlineWhitespace(text, position);
        if (firstContent == text.Length || text[firstContent] != '"')
        {
            var start = position;
            while (position < text.Length && !IsFieldBoundary(text[position], delimiter))
                position++;
            return text[start..position];
        }

        position = firstContent + 1;
        var value = new StringBuilder();
        while (position < text.Length)
        {
            var character = text[position++];
            if (character == '"')
            {
                if (position == text.Length || text[position] != '"')
                {
                    position = SkipInlineWhitespace(text, position);
                    if (position < text.Length && !IsFieldBoundary(text[position], delimiter)) throw Malformed();
                    return value.ToString();
                }
                position++;
            }
            else if (IsLineEnding(character))
            {
                var start = position - 1;
                var length = LineEndingLength(text, start);
                value.Append(text, start, length);
                position = start + length;
                line++;
                continue;
            }
            value.Append(character);
        }
        throw Malformed();
    }

    private static int SkipInlineWhitespace(string text, int position)
    {
        while (position < text.Length && !IsLineEnding(text[position]) && char.IsWhiteSpace(text[position]))
            position++;
        return position;
    }

    private static bool IsFieldBoundary(char character, char delimiter) => character == delimiter || IsLineEnding(character);
    private static bool IsLineEnding(char character) => character is '\r' or '\n';
    private static int LineEndingLength(string text, int position) =>
        text[position] == '\r' && position + 1 < text.Length && text[position + 1] == '\n' ? 2 : 1;

    private static ApiException Malformed() =>
        new(400, "FILE_INVALID_FORMAT", "Не удалось прочитать CSV. Проверьте кавычки и разделители.");

    private static ApiException Empty() => new(400, "FILE_EMPTY", "Файл пустой или не содержит задач.");
}
