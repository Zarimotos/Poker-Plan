using Microsoft.AspNetCore.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace PlanningPoker.Api.Infrastructure;

public sealed class ApiExceptionHandler(ILogger<ApiExceptionHandler> logger) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext context, Exception exception, CancellationToken ct)
    {
        var (status, code, message) = exception switch
        {
            ApiException error => (error.Status, error.Code, error.Message),
            BadHttpRequestException error => (error.StatusCode, "INVALID_REQUEST", "Проверьте формат запроса."),
            InvalidDataException => (400, "INVALID_REQUEST", "Некорректные данные формы."),
            DbUpdateConcurrencyException => (409, "CONCURRENT_CHANGE", "Состояние изменилось. Обновите данные."),
            DbUpdateException { InnerException: PostgresException { SqlState: "23505" } } =>
                (409, "DUPLICATE", "Такая запись уже существует."),
            _ when IsTransientDatabaseFailure(exception) =>
                (503, "DATABASE_UNAVAILABLE", "База данных временно недоступна. Повторите запрос."),
            _ => (500, "INTERNAL_ERROR", "Не удалось выполнить операцию. Повторите попытку.")
        };
        if (status >= 500) logger.LogError(exception, "Request failed: {Path}", context.Request.Path);
        context.Response.StatusCode = status;
        await context.Response.WriteAsJsonAsync(new ApiError(code, message), ct);
        return true;
    }

    private static bool IsTransientDatabaseFailure(Exception exception) => exception switch
    {
        NpgsqlException databaseError => databaseError.IsTransient,
        DbUpdateException or InvalidOperationException when exception.InnerException is { } inner =>
            IsTransientDatabaseFailure(inner),
        _ => false
    };
}
