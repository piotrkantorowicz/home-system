namespace Household.Application.EventHandlers;

using Household.Application.Common;
using Household.Contracts.Events;
using Household.Domain.Abstractions;
using Household.Domain.Events;
using Shared.Abstractions.Cqrs;
using Shared.Abstractions.Messaging;

/// <summary>Tells the person who sent the invitation that it was declined, via the outbox.</summary>
internal sealed class HouseholdInvitationDeclinedDomainEventHandler(
    MessageRecipientResolver recipients,
    IHouseholdRepository households,
    IPersonRepository persons,
    IIntegrationEventBus bus,
    TimeProvider clock) : IDomainEventHandler<HouseholdInvitationDeclinedDomainEvent>
{
    public async Task HandleAsync(HouseholdInvitationDeclinedDomainEvent domainEvent, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(domainEvent);

        if (await recipients.ResolveAsync(domainEvent.InvitedByPersonId, ct) is not { } recipient
            || await households.GetByIdAsync(domainEvent.HouseholdId, ct) is not { } household
            || await InviteeNameAsync(domainEvent, ct) is not { } inviteeName)
            return;

        await bus.PublishAsync(
            new HouseholdInvitationDeclinedIntegrationEvent(
                EventId: Guid.CreateVersion7(),
                OccurredAt: clock.GetUtcNow().UtcDateTime,
                UserId: recipient.AuthSubject,
                Locale: recipient.Language,
                InvitationId: domainEvent.InvitationId.Value,
                HouseholdName: household.Name,
                InviteeName: inviteeName),
            ct);
    }

    // The address comes first: the sender typed it, and may never have seen the name of the account behind it.
    private async Task<string?> InviteeNameAsync(HouseholdInvitationDeclinedDomainEvent domainEvent, CancellationToken ct)
        => domainEvent.Email
            ?? (domainEvent.TargetPersonId is { } personId
                ? (await persons.GetByIdAsync(personId, ct))?.DisplayName
                : null);
}
