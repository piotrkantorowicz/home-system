namespace DietPlanner.Application.Queries.GetWeightEntries;

using DietPlanner.Application.Persistence;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

internal sealed class GetWeightEntriesQueryHandler
    : IQueryHandler<GetWeightEntriesQuery, IReadOnlyList<WeightEntryDto>>
{
    private readonly IDietPlannerReadDbContext _dbContext;

    public GetWeightEntriesQueryHandler(IDietPlannerReadDbContext dbContext)
        => _dbContext = dbContext;

    public async Task<IReadOnlyList<WeightEntryDto>> HandleAsync(
        GetWeightEntriesQuery query, CancellationToken ct = default)
    {
        var entries = _dbContext.WeightEntries.AsNoTracking().Where(e => e.PersonId == query.PersonId);
        if (query.EntryId is { } rawId)
        {
            var id = WeightEntryId.From(rawId);
            entries = entries.Where(e => e.Id == id);
        }

        return await entries
            .Where(e => (query.From == null || e.Date >= query.From)
                && (query.To == null || e.Date <= query.To))
            .OrderBy(e => e.Date)
            .Select(e => new WeightEntryDto(e.Id.Value, e.Date, e.WeightKg, e.CreatedAt))
            .ToListAsync(ct);
    }
}
