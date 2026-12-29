namespace Household.Application.EventHandlers;

using Household.Application.Common;
using Household.Contracts.Events;
using Household.Domain.Abstractions;
using Household.Domain.Events;
using Shared.Abstractions.Cqrs;
using Shared.Abstractions.Messaging;

/// <summary>Tells the person who sent the invitation that it was accepted, via the outbox.</summary>
internal sealed class HouseholdInvitationAcceptedDomainEventHandler(
    MessageRecipientResolver recipients,
    IHouseholdRepository households,
    IPersonRepository persons,
    IIntegrationEventBus bus,
    TimeProvider clock) : IDomainEventHandler<HouseholdInvitationAcceptedDomainEvent>
{
    public async Task HandleAsync(HouseholdInvitationAcceptedDomainEvent domainEvent, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(domainEvent);

        if (await recipients.ResolveAsync(domainEvent.InvitedByPersonId, ct) is not { } recipient
            || await households.GetByIdAsync(domainEvent.HouseholdId, ct) is not { } household
            || await persons.GetByIdAsync(domainEvent.AcceptedByPersonId, ct) is not { } invitee)
            return;

        await bus.PublishAsync(
            new HouseholdInvitationAcceptedIntegrationEvent(
                EventId: Guid.CreateVersion7(),
                OccurredAt: clock.GetUtcNow().UtcDateTime,
                UserId: recipient.AuthSubject,
                Locale: recipient.Language,
                InvitationId: domainEvent.InvitationId.Value,
                HouseholdName: household.Name,
                InviteeName: invitee.DisplayName),
            ct);
    }
}
