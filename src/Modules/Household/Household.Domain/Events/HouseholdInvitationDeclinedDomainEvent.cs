namespace Household.Domain.Events;

using Household.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>Raised when the invitee turns an invitation down.</summary>
/// <param name="InvitationId">The declined invitation.</param>
/// <param name="HouseholdId">The household that was not joined.</param>
/// <param name="InvitedByPersonId">The owner who issued the invitation.</param>
/// <param name="Email">The normalised address invited, or <see langword="null"/> when addressed only by <paramref name="TargetPersonId"/>.</param>
/// <param name="TargetPersonId">The specific person invited, or <see langword="null"/> when addressed only by <paramref name="Email"/>.</param>
public sealed record HouseholdInvitationDeclinedDomainEvent(
    HouseholdInvitationId InvitationId,
    HouseholdId HouseholdId,
    PersonId InvitedByPersonId,
    string? Email,
    PersonId? TargetPersonId) : IDomainEvent;
