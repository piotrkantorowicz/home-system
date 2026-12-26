namespace Household.Application.Common;

using Household.Domain.Abstractions;
using Household.Domain.Aggregates;
using Household.Domain.Exceptions;
using Household.Domain.ValueObjects;
using HouseholdAggregate = Household.Domain.Aggregates.Household;

/// <summary>
/// Issues a pending <see cref="HouseholdInvitation"/> addressed by email, enforcing the consent
/// rule and the duplicate / already-a-member checks.
/// </summary>
internal sealed class HouseholdInvitationIssuer(
    IPersonRepository persons,
    IHouseholdRepository households,
    IHouseholdInvitationRepository invitations,
    TimeProvider clock)
{
    /// <summary>Creates and stages a pending invitation.</summary>
    /// <param name="household">The household being joined.</param>
    /// <param name="email">The invitee's address; a person already registered with it is targeted by id.</param>
    /// <param name="role">The role granted on acceptance; cannot be owner.</param>
    /// <param name="invitedByPersonId">The owner who issued it.</param>
    /// <param name="ct">Propagates cancellation to the storage calls.</param>
    /// <exception cref="HouseholdDomainException">
    /// The target already belongs to this or another household, or already has a pending invitation
    /// to this household.
    /// </exception>
    public async Task<HouseholdInvitationId> IssueAsync(
        HouseholdAggregate household,
        PersonEmail email,
        HouseholdRole role,
        PersonId invitedByPersonId,
        CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var existingPerson = await persons.GetByEmailAsync(email, ct);

        if (existingPerson is not null)
        {
            if (household.HasMember(existingPerson.Id))
                throw new HouseholdDomainException($"{existingPerson.DisplayName} is already in this household.") { Code = HouseholdErrorCodes.AlreadyMember };

            if (await households.GetByMemberPersonIdAsync(existingPerson.Id, ct) is not null)
                throw new HouseholdDomainException("This person already belongs to a household.") { Code = HouseholdErrorCodes.PersonInOtherHousehold };

            if (await invitations.HasPendingForPersonInHouseholdAsync(household.Id, existingPerson.Id, now, ct))
                throw new HouseholdDomainException("This person already has a pending invitation to this household.") { Code = HouseholdErrorCodes.DuplicateInvitation };
        }

        if (await invitations.HasPendingForEmailInHouseholdAsync(household.Id, email, now, ct))
            throw new HouseholdDomainException("There is already a pending invitation for that email.") { Code = HouseholdErrorCodes.DuplicateInvitation };

        var invitation = HouseholdInvitation.Create(
            HouseholdInvitationId.New(),
            household.Id,
            email,
            existingPerson?.Id,
            role,
            invitedByPersonId,
            now);

        await invitations.AddAsync(invitation, ct);
        return invitation.Id;
    }
}
