namespace Household.Application.Queries.ListMyTakeoverRequests;

using Household.Application.Persistence;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

internal sealed class ListMyTakeoverRequestsQueryHandler(IHouseholdReadDbContext db)
    : IQueryHandler<ListMyTakeoverRequestsQuery, IReadOnlyList<TakeoverRequestDto>>
{
    public async Task<IReadOnlyList<TakeoverRequestDto>> HandleAsync(
        ListMyTakeoverRequestsQuery query, CancellationToken ct = default)
        => await (
            from caller in db.Persons.AsNoTracking()
            join profile in db.Persons.AsNoTracking() on caller.Id equals profile.TakeoverAccountId
            from household in db.Households.AsNoTracking()
            from member in household.Members
            where caller.AuthSubject == query.AuthSubject && profile.IsManaged && member.PersonId == profile.Id
            orderby profile.DisplayName
            select new TakeoverRequestDto(profile.Id.Value, profile.DisplayName, household.Name, member.Role.ToString()))
            .ToListAsync(ct);
}
