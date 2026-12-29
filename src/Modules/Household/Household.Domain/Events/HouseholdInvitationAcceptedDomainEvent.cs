namespace Household.Domain.Events;

using Household.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>Raised when the invitee accepts an invitation.</summary>
/// <param name="InvitationId">The accepted invitation.</param>
/// <param name="HouseholdId">The household that was joined.</param>
/// <param name="InvitedByPersonId">The owner who issued the invitation.</param>
/// <param name="AcceptedByPersonId">The person who accepted.</param>
public sealed record HouseholdInvitationAcceptedDomainEvent(
    HouseholdInvitationId InvitationId,
    HouseholdId HouseholdId,
    PersonId InvitedByPersonId,
    PersonId AcceptedByPersonId) : IDomainEvent;
