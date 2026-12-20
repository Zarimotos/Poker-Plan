using Microsoft.EntityFrameworkCore;
using PlanningPoker.Api.Models;
using PlanningPoker.Api.Features.Collaboration;
using PlanningPoker.Api.Features.Estimation;

namespace PlanningPoker.Api.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public DbSet<PokerSession> Sessions => Set<PokerSession>();
    public DbSet<User> Users => Set<User>();
    public DbSet<SessionTask> Tasks => Set<SessionTask>();
    public DbSet<CsvImport> CsvImports => Set<CsvImport>();
    public DbSet<UsedRefreshToken> UsedRefreshTokens => Set<UsedRefreshToken>();
    public DbSet<CollaborationState> Collaboration => Set<CollaborationState>();
    public DbSet<GuestJoinAttempt> GuestJoinAttempts => Set<GuestJoinAttempt>();
    public DbSet<SessionHistory> History => Set<SessionHistory>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        modelBuilder.Entity<SessionHistory>().HasKey(history => history.SessionId);
        modelBuilder.Entity<SessionHistory>().HasOne<PokerSession>().WithOne()
            .HasForeignKey<SessionHistory>(history => history.SessionId).OnDelete(DeleteBehavior.Cascade);
        modelBuilder.Entity<SessionHistory>().Property(history => history.DataJson).HasColumnType("jsonb");
        modelBuilder.Entity<UsedRefreshToken>().HasIndex(token => token.ExpiresAt);
        modelBuilder.Entity<CollaborationState>().HasKey(state => state.SessionId);
        modelBuilder.Entity<CollaborationState>().HasOne<PokerSession>().WithOne()
            .HasForeignKey<CollaborationState>(state => state.SessionId).OnDelete(DeleteBehavior.Cascade);
        modelBuilder.Entity<CollaborationState>().HasIndex(state => state.InviteCode).IsUnique();
        modelBuilder.Entity<CollaborationState>().HasIndex(state => state.ShortCode).IsUnique();
        modelBuilder.Entity<CollaborationState>().Property(state => state.DataJson).HasColumnType("jsonb");
        modelBuilder.Entity<GuestJoinAttempt>().HasOne<PokerSession>().WithMany()
            .HasForeignKey(attempt => attempt.SessionId).OnDelete(DeleteBehavior.Cascade);
        modelBuilder.Entity<SessionTask>().HasOne<PokerSession>().WithMany()
            .HasForeignKey(task => task.SessionId).OnDelete(DeleteBehavior.Cascade);
        modelBuilder.Entity<SessionTask>().HasIndex(task => new { task.SessionId, task.ExternalId }).IsUnique();
        modelBuilder.Entity<SessionTask>().HasIndex(task => new { task.SessionId, task.Position }).IsUnique();
        modelBuilder.Entity<SessionTask>().Property(task => task.CreationKey).HasMaxLength(128);
        modelBuilder.Entity<SessionTask>().HasIndex(task => new { task.SessionId, task.CreationKey }).IsUnique();
        modelBuilder.Entity<SessionTask>().Property(task => task.AttributesJson).HasColumnType("jsonb");
        modelBuilder.Entity<SessionTask>().Property(task => task.SourceValuesJson).HasColumnType("jsonb");
        modelBuilder.Entity<CsvImport>().HasKey(import => import.SessionId);
        modelBuilder.Entity<CsvImport>().HasOne<PokerSession>().WithOne()
            .HasForeignKey<CsvImport>(import => import.SessionId).OnDelete(DeleteBehavior.Cascade);
        modelBuilder.Entity<CsvImport>().Property(import => import.DocumentJson).HasColumnType("jsonb");
        modelBuilder.Entity<CsvImport>().Property(import => import.MappingJson).HasColumnType("jsonb");
        modelBuilder.Entity<PokerSession>().HasOne<User>().WithMany()
            .HasForeignKey(session => session.OwnerId).OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<PokerSession>().Property(session => session.Status).HasConversion<string>();
        modelBuilder.Entity<PokerSession>().Property(session => session.CreationKey).HasMaxLength(128);
        modelBuilder.Entity<PokerSession>().HasIndex(session => new { session.OwnerId, session.CreationKey })
            .IsUnique().HasDatabaseName("UX_Sessions_Owner_CreationKey");
        modelBuilder.Entity<User>()
            .HasIndex(user => user.Email)
            .IsUnique();
    }
}
