namespace Notifications.Application.EventHandlers;

using System.Globalization;
using System.Text.Json;
using DietPlanner.Contracts.Events;
using Notifications.Application.Dispatching;
using Notifications.Application.Templates;
using Notifications.Domain.ValueObjects;
using Shared.Abstractions.Messaging;

internal sealed class MealsPlannedIntegrationEventHandler(INotificationDispatcher dispatcher)
    : IIntegrationEventHandler<MealsPlannedIntegrationEvent>
{
    public Task HandleAsync(MealsPlannedIntegrationEvent @event, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(@event);

        var placeholders = new Dictionary<string, string>
        {
            ["PlannedByName"] = @event.PlannedByName,
            ["MealCount"] = @event.MealCount.ToString(CultureInfo.InvariantCulture),
            ["Dates"] = MessageDates.Range(@event.FirstDate, @event.LastDate, @event.Locale)
        };

        var payload = JsonSerializer.Serialize(new
        {
            @event.PlannedByName,
            @event.MealCount,
            @event.FirstDate,
            @event.LastDate
        });

        return dispatcher.DispatchAsync(
            NotificationType.MealsPlanned,
            @event.UserId,
            @event.Locale,
            payload,
            placeholders,
            ct);
    }
}
