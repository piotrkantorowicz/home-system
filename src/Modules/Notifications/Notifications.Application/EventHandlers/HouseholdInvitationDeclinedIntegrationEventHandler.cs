namespace Notifications.Application.EventHandlers;

using System.Text.Json;
using Household.Contracts.Events;
using Notifications.Application.Dispatching;
using Notifications.Domain.ValueObjects;
using Shared.Abstractions.Messaging;

internal sealed class HouseholdInvitationDeclinedIntegrationEventHandler(INotificationDispatcher dispatcher)
    : IIntegrationEventHandler<HouseholdInvitationDeclinedIntegrationEvent>
{
    public Task HandleAsync(HouseholdInvitationDeclinedIntegrationEvent @event, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(@event);

        var placeholders = new Dictionary<string, string>
        {
            ["HouseholdName"] = @event.HouseholdName,
            ["InviteeName"] = @event.InviteeName
        };

        var payload = JsonSerializer.Serialize(new
        {
            @event.InvitationId,
            @event.HouseholdName,
            @event.InviteeName
        });

        return dispatcher.DispatchAsync(
            NotificationType.HouseholdInvitationDeclined,
            @event.UserId,
            @event.Locale,
            payload,
            placeholders,
            ct);
    }
}
