namespace Investments.Infrastructure.Persistence.Repositories;

using Investments.Domain.Abstractions;
using Investments.Domain.Aggregates;
using Investments.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

internal sealed class ContributionRepository(InvestmentsDbContext dbContext) : IContributionRepository
{
    public async Task AddAsync(Contribution contribution, CancellationToken ct)
        => await dbContext.Contributions.AddAsync(contribution, ct);

    public async Task LockRequestAsync(Guid householdId, Guid personId, Guid clientRequestId, CancellationToken ct)
    {
        var key = $"contribution-request:{householdId}:{personId}:{clientRequestId}";
        await dbContext.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);
    }

    public async Task<Contribution?> FindByRequestAsync(Guid householdId, Guid personId, Guid clientRequestId, CancellationToken ct)
        => await dbContext.Contributions.AsNoTracking().FirstOrDefaultAsync(
            c => c.HouseholdId == householdId && c.RecordedByPersonId == personId && c.ClientRequestId == clientRequestId, ct);

    public async Task<Contribution?> GetAsync(WalletId walletId, ContributionId id, CancellationToken ct)
        => await dbContext.Contributions.FirstOrDefaultAsync(c => c.Id == id && c.WalletId == walletId, ct);

    public void Remove(Contribution contribution) => dbContext.Contributions.Remove(contribution);
}
