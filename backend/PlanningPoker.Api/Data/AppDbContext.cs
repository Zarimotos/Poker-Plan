using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Models;

namespace PlanningPoker.Api.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public DbSet<PokerSession> Sessions => Set<PokerSession>();
}