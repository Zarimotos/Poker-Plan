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

var builder = WebApplication.CreateBuilder(args);
var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException("Строка подключения не задана.");
builder.Services.AddDbContext<AppDbContext>(options => options.UseNpgsql(connectionString));
builder.Services.AddScoped<IPasswordHasher<User>, PasswordHasher<User>>();
builder.Services.AddAuthentication(BearerTokenDefaults.AuthenticationScheme).AddBearerToken();
builder.Services.AddAuthorization();
builder.Services.AddScoped<SessionAccess>();
builder.Services.AddOptions<CsvOptions>().BindConfiguration("Csv")
    .Validate(options => options.MaxBytes > 0 && options.MaxTasks > 0).ValidateOnStart();
builder.Services.AddSingleton<CsvParser>();
builder.Services.AddSingleton<CsvValidator>();
builder.Services.AddExceptionHandler<ApiExceptionHandler>();
builder.Services.AddProblemDetails();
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
app.UseAuthentication();
app.UseAuthorization();
app.MapGet("/health", () => "Healthy!");
app.MapGet("/health/db", async (AppDbContext db, CancellationToken ct) =>
    await db.Database.CanConnectAsync(ct) ? Results.Ok("Database connected") : Results.StatusCode(503));
foreach (var prefix in new[] { "", "/api/v1" })
{
    app.MapGroup(prefix + "/auth").MapAuthEndpoints();
    app.MapGroup(prefix + "/sessions").RequireAuthorization()
        .MapSessionEndpoints().MapImportEndpoints().MapEstimationEndpoints();
}
app.Run();
public partial class Program { }
