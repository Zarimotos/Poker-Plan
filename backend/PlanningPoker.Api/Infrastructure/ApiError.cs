namespace PlanningPoker.Api.Infrastructure;

public record ApiError(string Code, string Message);

public sealed class ApiException(int status, string code, string message) : Exception(message)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
}
