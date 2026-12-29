namespace Notifications.Application.EventHandlers;

using System.Text.Json;
using Household.Contracts.Events;
using Notifications.Application.Dispatching;
using Notifications.Domain.ValueObjects;
using Shared.Abstractions.Messaging;

internal sealed class HouseholdInvitationReceivedIntegrationEventHandler(INotificationDispatcher dispatcher)
    : IIntegrationEventHandler<HouseholdInvitationReceivedIntegrationEvent>
{
    public Task HandleAsync(HouseholdInvitationReceivedIntegrationEvent @event, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(@event);

        var placeholders = new Dictionary<string, string>
        {
            ["HouseholdName"] = @event.HouseholdName,
            ["InvitedByName"] = @event.InvitedByName
        };

        var payload = JsonSerializer.Serialize(new
        {
            @event.InvitationId,
            @event.HouseholdName,
            @event.InvitedByName
        });

        return dispatcher.DispatchAsync(
            NotificationType.HouseholdInvitationReceived,
            @event.UserId,
            @event.Locale,
            payload,
            placeholders,
            ct);
    }
}
