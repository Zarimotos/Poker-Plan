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
    public DbSet<User> Users => Set<User>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        modelBuilder.Entity<PokerSession>().HasOne<User>().WithMany()
            .HasForeignKey(session => session.OwnerId).OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<PokerSession>().Property(session => session.Status).HasConversion<string>();
        modelBuilder.Entity<User>()
            .HasIndex(user => user.Email)
            .IsUnique();
    }
}
