using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Features.Auth;
using PlanningPoker.Api.Features.Sessions;
using PlanningPoker.Api.Infrastructure;
using PlanningPoker.Api.Models;
using PlanningPoker.Api.Features.Import;
using PlanningPoker.Api.Features.Estimation;
using PlanningPoker.Api.Features.Collaboration;
using System.Security.Claims;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.Options;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Http.Timeouts;

var builder = WebApplication.CreateBuilder(args);
var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException("Строка подключения не задана.");
builder.Services.AddDbContext<AppDbContext>(options => options.UseNpgsql(connectionString));
builder.Services.AddScoped<IPasswordHasher<User>, PasswordHasher<User>>();
const string sessionHubPath = "/api/v1/hubs/sessions";
builder.Services.AddAuthentication(BearerTokenDefaults.AuthenticationScheme).AddBearerToken(options =>
{
    options.Events.OnMessageReceived = context =>
    {
        if (context.Request.Path == sessionHubPath && context.Request.Query.TryGetValue("access_token", out var token) &&
            (context.HttpContext.WebSockets.IsWebSocketRequest ||
             context.Request.Headers.Accept.Any(value => value?.Contains("text/event-stream", StringComparison.OrdinalIgnoreCase) == true)))
            context.Token = token;
        return Task.CompletedTask;
    };
});
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddHostedService<RefreshTokenCleanup>();
builder.Services.AddAuthorization(options => options.AddPolicy("HostAccount", policy =>
    policy.RequireAuthenticatedUser().RequireClaim(ClaimTypes.NameIdentifier)));
builder.Services.AddSignalR();
builder.Services.AddSingleton<SessionChanges>();
builder.Services.AddScoped<SessionAccess>();
builder.Services.AddScoped<HistoryUpdates>();
builder.Services.AddOptions<CsvOptions>().BindConfiguration("Csv")
    .Validate(options => options.MaxBytes > 0 && options.MaxTasks > 0)
    .Validate(options => CsvOptions.IsValidDelimiter(options.Delimiter),
        "Csv:Delimiter должен быть одним видимым символом, отличным от двойной кавычки.")
    .ValidateOnStart();
builder.Services.AddSingleton<CsvParser>();
builder.Services.AddSingleton<CsvValidator>();
builder.Services.AddExceptionHandler<ApiExceptionHandler>();
builder.Services.AddProblemDetails();
var csvTimeoutSeconds = builder.Configuration.GetValue("Csv:TimeoutSeconds", CsvOptions.DefaultTimeoutSeconds);
if (csvTimeoutSeconds <= 0) throw new InvalidOperationException("Csv:TimeoutSeconds должен быть положительным.");
builder.Services.AddRequestTimeouts(options => options.AddPolicy("csv", new RequestTimeoutPolicy
{
    Timeout = TimeSpan.FromSeconds(csvTimeoutSeconds),
    TimeoutStatusCode = StatusCodes.Status504GatewayTimeout,
    WriteTimeoutResponse = context => context.Response.WriteAsJsonAsync(
        new ApiError("CSV_TIMEOUT", "Превышено время обработки CSV. Повторите запрос."), CancellationToken.None)
}));
builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
{
    var origins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
    if (origins.Length > 0) policy.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()
        .WithExposedHeaders("Location", "Content-Disposition");
}));
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("auth", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("invitation", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});
builder.Services.ConfigureHttpJsonOptions(options =>
    options.SerializerOptions.Converters.Add(new System.Text.Json.Serialization.JsonStringEnumConverter()));
var app = builder.Build();
app.UseExceptionHandler();
app.UseStatusCodePages(async context =>
{
    var response = context.HttpContext.Response;
    await response.WriteAsJsonAsync(new ApiError($"HTTP_{response.StatusCode}",
        response.StatusCode switch { 401 => "Необходим вход.", 403 => "Доступ запрещён.",
            404 => "Ресурс не найден.", _ => "Не удалось выполнить запрос." }));
});
app.UseWebSockets();
app.UseAuthentication();
app.UseCors();
app.UseRateLimiter();
app.UseAuthorization();
app.UseRequestTimeouts();
app.Use(async (context, next) =>
{
    var path = context.Request.Path.Value?.TrimEnd('/');
    if (path?.EndsWith("/csv/preview", StringComparison.OrdinalIgnoreCase) == true && HttpMethods.IsPost(context.Request.Method)
        || path?.EndsWith("/history", StringComparison.OrdinalIgnoreCase) == true && HttpMethods.IsPut(context.Request.Method))
    {
        var limit = (long)context.RequestServices.GetRequiredService<IOptions<CsvOptions>>().Value.MaxBytes + 65536;
        if (context.Request.ContentLength > limit)
            throw new ApiException(413, "FILE_TOO_LARGE", "Превышен размер загрузки CSV.");
        var feature = context.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (feature is { IsReadOnly: false }) feature.MaxRequestBodySize = limit;
    }
    await next(context);
});
app.MapGet("/health", () => "Healthy!");
app.MapGet("/health/db", async (AppDbContext db, CancellationToken ct) =>
    await db.Database.CanConnectAsync(ct) ? Results.Ok("Database connected") : Results.StatusCode(503));
foreach (var prefix in new[] { "", "/api/v1" })
{
    app.MapGroup(prefix + "/auth").MapAuthEndpoints();
    app.MapGroup(prefix + "/sessions").RequireAuthorization("HostAccount")
        .MapSessionEndpoints().MapImportEndpoints().MapEstimationEndpoints();
    var members = app.MapGroup(prefix + "/sessions").RequireAuthorization();
    members.MapGet("/{sessionId:guid}/summary", EstimationEndpoints.Summary);
    members.MapGet("/{sessionId:guid}/tasks/{taskId:guid}/similar", HistoricalTasks.Find);
}
app.MapGroup("/api/v1/sessions").RequireAuthorization().MapCollaboration();
app.MapHub<SessionHub>(sessionHubPath, options => options.CloseOnAuthenticationExpiration = true).RequireAuthorization();
if (app.Configuration.GetValue<bool>("Database:ApplyMigrationsOnStartup"))
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
}

await app.RunAsync();
public partial class Program { }
