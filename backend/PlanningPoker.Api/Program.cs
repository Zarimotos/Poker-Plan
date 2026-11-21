using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;
using PlanningPoker.Api.Contracts;
using PlanningPoker.Api.Models;
using Microsoft.AspNetCore.Identity;

var builder = WebApplication.CreateBuilder(args);

var connectionString =
    builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException("Строка подключения не задана.");

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(connectionString));
builder.Services.AddScoped<IPasswordHasher<User>, PasswordHasher<User>>();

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

app.MapPost("/auth/register", async (
    RegisterRequest request,
    AppDbContext db,
    IPasswordHasher<User> passwordHasher,
    CancellationToken cancellationToken) =>
    {
        if (string.IsNullOrWhiteSpace(request.DisplayName)
            || string.IsNullOrWhiteSpace(request.Email)
            || string.IsNullOrWhiteSpace(request.Password))
        {
            return Results.BadRequest(new
            {
                message = "Имя, почта и пароль не должны быть пустыми"
            });
        }

        var email = request.Email
            .Trim()
            .ToLowerInvariant();

        if (await db.Users.AnyAsync(user => user.Email == email, cancellationToken))
        {
            return Results.Conflict(new
            {
                message = "Пользователь уже был зарегистрирован"
            });
        }

        var user = new User
        {
            Id = Guid.NewGuid(),
            DisplayName = request.DisplayName.Trim(),
            Email = email,
            PasswordHash = string.Empty
        };

        user.PasswordHash = passwordHasher.HashPassword(user, request.Password);
        db.Users.Add(user);
        await db.SaveChangesAsync(cancellationToken);
        return Results.Ok(new
        {
            user.Id,
            user.DisplayName,
            user.Email,
        });
    }
);

app.Run();

public partial class Program
{
}