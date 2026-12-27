namespace Household.Application.Commands.AcceptProfileTakeover;

using Household.Application.Common;
using Household.Domain.Abstractions;
using Household.Domain.Aggregates;
using Household.Domain.Exceptions;
using Household.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class AcceptProfileTakeoverCommandHandler(
    HouseholdAccessService access,
    IPersonRepository persons,
    IHouseholdRepository households,
    IHouseholdInvitationRepository invitations,
    IHouseholdUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<AcceptProfileTakeoverCommand>
{
    public async Task HandleAsync(AcceptProfileTakeoverCommand command, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        // Creating or joining a household takes the same lock, so the caller cannot get one in between.
        await persons.LockAuthSubjectAsync(command.RequestingAuthSubject, ct);
        var caller = await access.RequirePersonAsync(command.RequestingAuthSubject, ct);

        if (await households.GetByMemberPersonIdAsync(caller.Id, ct) is not null)
            throw new HouseholdDomainException("You already belong to a household.") { Code = HouseholdErrorCodes.AlreadyInHousehold };

        var requests = await persons.GetTakeoverRequestsAsync(caller.Id, ct);
        var profile = requests.SingleOrDefault(p => p.Id.Value == command.PersonId);
        var household = profile is null ? null : await households.GetByMemberPersonIdAsync(profile.Id, ct);
        if (profile is null || household is null)
            throw new NotFoundException("Takeover request", command.PersonId) { Code = HouseholdErrorCodes.TakeoverRequestNotFound };

        // Before the login moves: afterwards the caller has no address to match.
        await SettleInvitationsAsync(caller, profile.Id, household.Id, now, ct);
        profile.TakeOverWith(caller, now);
        foreach (var other in requests.Where(p => p != profile))
            other.CancelPendingAccountLink(now);

        try
        {
            await unitOfWork.CommitAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            // An invitation was revoked meanwhile. The request itself still waits, so the caller can simply try again.
            throw new HouseholdDomainException("Somebody else changed this at the same time. Refresh and try again.") { Code = HouseholdErrorCodes.ChangedMeanwhile };
        }
    }

    /// <summary>
    /// The caller becomes a member of the profile's household, so its invitations are settled. Those of other households
    /// move along, as they stay with anybody who joins a household.
    /// </summary>
    private async Task SettleInvitationsAsync(
        Person caller, PersonId profileId, HouseholdId householdId, DateTime now, CancellationToken ct)
    {
        var pending = await invitations.ListPendingForAsync(caller.Id, caller.Email, ct);
        foreach (var invitation in pending.Where(i => i.IsAddressedTo(caller.Id, caller.Email)))
        {
            if (invitation.HouseholdId == householdId)
                invitation.Revoke(now);
            else
                invitation.FollowInviteeTo(profileId);
        }
    }
}
