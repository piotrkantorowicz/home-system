namespace Household.Application.EventHandlers;

using Household.Application.Common;
using Household.Contracts.Events;
using Household.Domain.Abstractions;
using Household.Domain.Events;
using Shared.Abstractions.Cqrs;
using Shared.Abstractions.Messaging;

/// <summary>Tells an invited person who already has an account, via the outbox. An address without an account has nobody to tell.</summary>
internal sealed class HouseholdInvitationCreatedDomainEventHandler(
    MessageRecipientResolver recipients,
    IHouseholdRepository households,
    IPersonRepository persons,
    IIntegrationEventBus bus,
    TimeProvider clock) : IDomainEventHandler<HouseholdInvitationCreatedDomainEvent>
{
    public async Task HandleAsync(HouseholdInvitationCreatedDomainEvent domainEvent, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(domainEvent);

        if (domainEvent.TargetPersonId is null
            || await recipients.ResolveAsync(domainEvent.TargetPersonId, ct) is not { } recipient
            || await households.GetByIdAsync(domainEvent.HouseholdId, ct) is not { } household
            || await persons.GetByIdAsync(domainEvent.InvitedByPersonId, ct) is not { } inviter)
            return;

        await bus.PublishAsync(
            new HouseholdInvitationReceivedIntegrationEvent(
                EventId: Guid.CreateVersion7(),
                OccurredAt: clock.GetUtcNow().UtcDateTime,
                UserId: recipient.AuthSubject,
                Locale: recipient.Language,
                InvitationId: domainEvent.InvitationId.Value,
                HouseholdName: household.Name,
                InvitedByName: inviter.DisplayName),
            ct);
    }
}
