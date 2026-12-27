namespace Household.Application.Common;

using Household.Domain.Abstractions;
using Household.Domain.Aggregates;

/// <summary>What every command does that makes the caller a member of a household.</summary>
internal static class HouseholdMembershipRecorder
{
    /// <summary>
    /// Records the membership and withdraws the requests to take over a managed profile. The account can no longer
    /// accept them, and an owner would wait for it in vain.
    /// </summary>
    public static async Task RecordHouseholdMembershipAsync(
        this IPersonRepository persons, Person caller, DateTime now, CancellationToken ct)
    {
        caller.RecordHouseholdMembership();
        foreach (var profile in await persons.GetTakeoverRequestsAsync(caller.Id, ct))
            profile.CancelPendingAccountLink(now);
    }
}
