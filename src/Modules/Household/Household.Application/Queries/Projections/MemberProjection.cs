namespace Household.Application.Queries.Projections;

using Household.Application.Persistence;
using Household.Domain.Entities;
using Household.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// Joins a household's members to their <c>Person</c> records for display. Kept in one place
/// because both <c>GetMyHousehold</c> and <c>ListHouseholdMembers</c> need it.
/// </summary>
internal static class MemberProjection
{
    public static async Task<IReadOnlyList<HouseholdMemberDto>> LoadAsync(
        IHouseholdReadDbContext db,
        IEnumerable<HouseholdMember> members,
        PersonId callerId,
        CancellationToken ct)
    {
        var memberList = members.ToList();
        // Only an owner sets the address, so nobody else gets to see it.
        var callerIsOwner = memberList.Any(m => m.PersonId == callerId && m.Role == HouseholdRole.Owner);
        var personIds = memberList.Select(m => m.PersonId).ToList();

        var persons = await db.Persons.AsNoTracking()
            .Where(p => personIds.Contains(p.Id))
            .Select(p => new
            {
                p.Id,
                p.DisplayName,
                p.AvatarUrl,
                p.IsManaged,
                PendingEmail = callerIsOwner && p.IsManaged && p.Email != null ? p.Email.Value : null,
                AwaitsAcceptance = callerIsOwner && p.IsManaged && p.TakeoverAccountId != null,
            })
            .ToDictionaryAsync(p => p.Id, ct);

        return memberList
            .Select(m =>
            {
                var person = persons.GetValueOrDefault(m.PersonId);
                return new HouseholdMemberDto(
                    m.PersonId.Value,
                    person?.DisplayName ?? "Unknown",
                    person?.AvatarUrl,
                    m.Role.ToString(),
                    m.Nickname,
                    person?.IsManaged ?? false,
                    person?.PendingEmail,
                    person?.AwaitsAcceptance ?? false);
            })
            .OrderByDescending(m => m.Role == nameof(HouseholdRole.Owner))
            .ThenBy(m => m.DisplayName)
            .ToList();
    }
}
