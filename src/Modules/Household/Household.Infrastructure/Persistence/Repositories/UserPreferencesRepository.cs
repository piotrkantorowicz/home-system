namespace Household.Infrastructure.Persistence.Repositories;

using Household.Domain.Abstractions;
using Household.Domain.Aggregates;
using Household.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

internal sealed class UserPreferencesRepository(HouseholdDbContext dbContext) : IUserPreferencesRepository
{
    public Task<UserPreferences?> GetAsync(UserPreferencesId id, CancellationToken ct = default)
        => dbContext.UserPreferences.FirstOrDefaultAsync(p => p.Id == id, ct);

    public async Task AddAsync(UserPreferences preferences, CancellationToken ct = default)
        => await dbContext.UserPreferences.AddAsync(preferences, ct);
}
