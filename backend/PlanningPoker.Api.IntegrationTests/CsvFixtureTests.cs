using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using PlanningPoker.Api.Features.Import;
using PlanningPoker.Api.Infrastructure;

namespace PlanningPoker.Api.IntegrationTests;

public class CsvFixtureTests
{
    private readonly CsvParser parser = new(Options.Create(new CsvOptions()));
    private readonly CsvValidator validator = new();

    [Theory]
    [InlineData("valid-tasks.csv", 2, 0)]
    [InlineData("localized-headers.csv", 1, 0)]
    [InlineData("custom-attributes.csv", 1, 0)]
    [InlineData("row-errors.csv", 0, 2)]
    [InlineData("duplicate-ids.csv", 1, 1)]
    [InlineData("mixed-results.csv", 2, 1)]
    [InlineData("existing-final-sp-values.csv", 2, 0)]
    [InlineData("youtrack-export.csv", 1, 0)]
    public async Task Fixture_ProducesExpectedPreview(string name, int valid, int invalid)
    {
        var document = await Read(name);
        List<ColumnMapping> mapping = [.. CsvImportTests.Mapping];
        if (name == "custom-attributes.csv")
            mapping.AddRange([new(3, "ATTRIBUTE", "Component"), new(4, "ATTRIBUTE", "Scope")]);
        if (name == "youtrack-export.csv")
            mapping.AddRange([new(3, "DESCRIPTION"), new(4, "YOUTRACK_URL")]);
        var preview = validator.Validate(Guid.NewGuid(), document, mapping);
        Assert.Equal(valid, preview.ValidTasks);
        Assert.Equal(invalid, preview.InvalidRows);
        if (name == "row-errors.csv")
        {
            var error = Assert.Single(preview.Tasks[1].Errors);
            Assert.Equal("Title", error.SourceColumn);
            Assert.Equal(1, error.ColumnIndex);
        }
        if (name == "mixed-results.csv")
            Assert.Equal(5, Assert.Single(preview.Tasks, task => !task.IsValid).RowNumber);
    }

    [Theory]
    [InlineData("empty-file.csv", "FILE_EMPTY")]
    [InlineData("headers-only.csv", "FILE_EMPTY")]
    [InlineData("invalid-structure.csv", "FILE_INVALID_FORMAT")]
    public async Task MalformedFixture_IsRejected(string name, string code)
    {
        var error = await Assert.ThrowsAsync<ApiException>(() => Read(name));
        Assert.Equal(code, error.Code);
    }

    [Fact]
    public async Task MissingPointsColumn_ExplainsHowToAddIt()
    {
        var document = await Read("no-final-sp-column.csv");
        var error = Assert.Throws<ApiException>(() => validator.Validate(Guid.NewGuid(), document,
            [new(0, "TASK_ID"), new(1, "TITLE")]));
        Assert.Equal("MISSING_REQUIRED_COLUMN", error.Code);
        Assert.Contains("вручную", error.Message);
    }

    [Fact]
    public async Task Utf8Bom_IsNotPartOfFirstHeader()
    {
        byte[] bytes = [.. new UTF8Encoding(true).GetPreamble(), .. Encoding.UTF8.GetBytes("Ключ,Название,SP\nA,Тест,")];
        using var stream = new MemoryStream(bytes);
        var document = await parser.Read(new FormFile(stream, 0, stream.Length, "file", "bom.csv"), CancellationToken.None);
        Assert.Equal("Ключ", document.Headers[0]);
        Assert.Equal("Тест", document.Rows[0].Values[1]);
    }

    private async Task<CsvDocument> Read(string name)
    {
        using var stream = File.OpenRead(Path.Combine(AppContext.BaseDirectory, "Fixtures", name));
        return await parser.Read(new FormFile(stream, 0, stream.Length, "file", name), CancellationToken.None);
    }
}
