using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Data;

namespace PlanningPoker.Api.Features.Auth;

public sealed class RefreshTokenCleanup(IServiceScopeFactory services, TimeProvider clock,
    ILogger<RefreshTokenCleanup> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1), clock);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                var now = clock.GetUtcNow();
                await using var scope = services.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                await db.UsedRefreshTokens.Where(token => token.ExpiresAt <= now).ExecuteDeleteAsync(stoppingToken);
            }
            catch (Exception error) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning(error, "Unable to delete expired refresh token records");
            }
        }
    }
}
