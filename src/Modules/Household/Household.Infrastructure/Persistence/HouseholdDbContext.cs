namespace Household.Infrastructure.Persistence;

using Household.Application.Persistence;
using Household.Domain.Abstractions;
using Household.Domain.Aggregates;
using Household.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;
using Shared.Infrastructure.Messaging.Ef.Inbox;
using Shared.Infrastructure.Messaging.Ef.Outbox;
using HouseholdAggregate = Household.Domain.Aggregates.Household;

internal sealed class HouseholdDbContext : DbContext, IHouseholdUnitOfWork, IHouseholdReadDbContext
{
    public HouseholdDbContext(DbContextOptions<HouseholdDbContext> options) : base(options) { }

    public DbSet<Person> Persons => Set<Person>();
    public DbSet<HouseholdAggregate> Households => Set<HouseholdAggregate>();
    public DbSet<HouseholdInvitation> HouseholdInvitations => Set<HouseholdInvitation>();
    public DbSet<UserPreferences> UserPreferences => Set<UserPreferences>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(HouseholdDbContext).Assembly);
        modelBuilder.ApplyConfiguration(new OutboxMessageEntityConfiguration());
        modelBuilder.ApplyConfiguration(new InboxMessageEntityConfiguration());
        base.OnModelCreating(modelBuilder);
    }

    public async Task CommitAsync(CancellationToken ct = default)
    {
        try
        {
            await SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException ex) when (ex.Entries.All(e => e.Entity is not HouseholdInvitation))
        {
            // Here and not in each handler: every command that changes a person, or removes a member or a household, can lose this race. What a changed
            // invitation means depends on the command, so that one is left to the handler.
            throw new HouseholdDomainException("Somebody else changed this at the same time. Refresh and try again.") { Code = HouseholdErrorCodes.ChangedMeanwhile };
        }
    }
}
