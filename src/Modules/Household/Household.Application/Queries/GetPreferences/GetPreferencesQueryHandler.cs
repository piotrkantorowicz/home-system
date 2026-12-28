namespace Household.Application.Queries.GetPreferences;

using Household.Application.Persistence;
using Household.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

internal sealed class GetPreferencesQueryHandler(IHouseholdReadDbContext db)
    : IQueryHandler<GetPreferencesQuery, PreferencesDto>
{
    public async Task<PreferencesDto> HandleAsync(GetPreferencesQuery query, CancellationToken ct = default)
    {
        var id = new UserPreferencesId(query.AuthSubject);
        var preferences = await db.UserPreferences.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id, ct);
        return PreferencesDto.From(preferences);
    }
}
