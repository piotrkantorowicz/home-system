namespace Household.Contracts.Events;

using Shared.Abstractions.Messaging;

/// <summary>Raised when a person who has an account is invited to a household. Consumed by Notifications.</summary>
/// <param name="EventId">Unique identity of this occurrence; consumers de-duplicate on it.</param>
/// <param name="OccurredAt">When the event was raised, UTC.</param>
/// <param name="UserId">Auth subject of the invited person, whom the notification is for.</param>
/// <param name="Locale">That account's language (<c>en</c> or <c>pl</c>) for rendering the notification text.</param>
/// <param name="InvitationId">The invitation.</param>
/// <param name="HouseholdName">Name of the household at that time.</param>
/// <param name="InvitedByName">Display name of the owner who sent the invitation.</param>
public sealed record HouseholdInvitationReceivedIntegrationEvent(
    Guid EventId,
    DateTime OccurredAt,
    string UserId,
    string Locale,
    Guid InvitationId,
    string HouseholdName,
    string InvitedByName) : IIntegrationEvent;
