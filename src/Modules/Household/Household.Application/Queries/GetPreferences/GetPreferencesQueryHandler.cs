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
        var stored = await db.UserPreferences.AsNoTracking()
            .Where(p => p.Id == id)
            .Select(p => new PreferencesDto(
                p.Language,
                p.Theme,
                p.Palette,
                p.EnergyUnit,
                p.WeightUnit,
                p.VolumeUnit,
                p.WeekStart,
                p.ThinSpaceThousands))
            .FirstOrDefaultAsync(ct);
        return stored?.OfferedOnly() ?? PreferencesDto.Nothing;
    }
}
