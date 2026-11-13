using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Contracts;
using PlanningPoker.Api.Models;

var builder = WebApplication.CreateBuilder(args);

var connectionString =
    builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException("Строка подключения не задана.");

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(connectionString));

var app = builder.Build();

app.MapGet("/", () => "Hello World!");
app.MapGet("/health", () => "Healthy!");

app.MapGet("/health/db", async (AppDbContext db) =>
{
    var connected = await db.Database.CanConnectAsync();

    return connected
        ? Results.Ok("Database connected")
        : Results.StatusCode(503);
});

app.MapPost("/sessions", async (
    CreateSessionRequest request,
    AppDbContext db,
    CancellationToken cancellationToken) =>
{
    if (string.IsNullOrWhiteSpace(request.Name) ||
        string.IsNullOrWhiteSpace(request.HostName))
    {
        return Results.BadRequest(new
        {
            message = "Название сессии и имя ведущего обязательны."
        });
    }

    var session = new PokerSession
    {
        Id = Guid.NewGuid(),
        Name = request.Name.Trim(),
        HostName = request.HostName.Trim(),
        CreatedAt = DateTimeOffset.UtcNow
    };

    db.Sessions.Add(session);
    await db.SaveChangesAsync(cancellationToken);

    return Results.Created($"/sessions/{session.Id}", new
    {
        session.Id,
        session.Name,
        session.HostName,
        session.CreatedAt
    });
});

app.MapGet("/sessions/{id}", async (
    Guid id,
    AppDbContext db,
    CancellationToken cancellationToken) =>
{
    var session = await db.Sessions
        .AsNoTracking()
        .FirstOrDefaultAsync(session => session.Id == id, cancellationToken);

    if (session is null)
    {
        return Results.NotFound();
    }

    return Results.Ok(new
    {
        session.Id,
        session.Name,
        session.HostName,
        session.CreatedAt
    });
});

app.Run();

public partial class Program
{
}