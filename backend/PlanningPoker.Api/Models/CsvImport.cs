namespace PlanningPoker.Api.Models;

public class CsvImport
{
    public Guid SessionId { get; set; }
    public Guid PreviewId { get; set; }
    public required string FileName { get; set; }
    public required string DocumentJson { get; set; }
    public string? MappingJson { get; set; }
    public bool Confirmed { get; set; }
}
