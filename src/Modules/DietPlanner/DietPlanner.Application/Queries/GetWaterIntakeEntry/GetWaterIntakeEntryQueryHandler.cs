namespace DietPlanner.Application.Queries.GetWaterIntakeEntry;

using DietPlanner.Application.Persistence;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class GetWaterIntakeEntryQueryHandler(IDietPlannerReadDbContext dbContext)
    : IQueryHandler<GetWaterIntakeEntryQuery, LoggedDrinkDto>
{
    public async Task<LoggedDrinkDto> HandleAsync(GetWaterIntakeEntryQuery query, CancellationToken ct = default)
    {
        var id = WaterIntakeId.From(query.Id);
        return await dbContext.WaterIntakes
            .AsNoTracking()
            .Where(w => w.Id == id && w.PersonId == query.PersonId)
            .Select(w => new LoggedDrinkDto(w.Date, w.AmountMl, w.Note))
            .FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("WaterIntake", query.Id);
    }
}
