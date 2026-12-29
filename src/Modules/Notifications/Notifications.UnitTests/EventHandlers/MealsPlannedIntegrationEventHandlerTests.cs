namespace Notifications.UnitTests.EventHandlers;

using DietPlanner.Contracts.Events;
#pragma warning disable IDE0005 // REASON: InternalsVisibleTo prevents Roslyn from resolving internal test types.
using Notifications.Application.Dispatching;
using Notifications.Application.EventHandlers;
#pragma warning restore IDE0005
using Notifications.Domain.ValueObjects;

/// <summary>Unit tests for <c>MealsPlannedIntegrationEventHandler</c>: the dispatcher is substituted with NSubstitute.</summary>
public sealed class MealsPlannedIntegrationEventHandlerTests
{
    /// <summary>The message goes to the account in the event, in its language, with the values that the text uses.</summary>
    [Fact]
    public async Task HandleAsync_DispatchesToTheRecipientWithTheValues()
    {
        var dispatcher = Substitute.For<INotificationDispatcher>();

        await new MealsPlannedIntegrationEventHandler(dispatcher).HandleAsync(
            new MealsPlannedIntegrationEvent(
                EventId: Guid.NewGuid(), OccurredAt: TestClock.UtcNow,
                UserId: "u1", Locale: "pl",
                PlannedByName: "Ann", MealCount: 2, FirstDate: new DateOnly(2026, 5, 4), LastDate: new DateOnly(2026, 5, 5)),
            TestContext.Current.CancellationToken);

        await dispatcher.Received(1).DispatchAsync(
            NotificationType.MealsPlanned,
            "u1",
            "pl",
            Arg.Is<string>(payload => payload.Contains("2026-05-04") && payload.Contains("2026-05-05")),
            Arg.Is<IReadOnlyDictionary<string, string>>(d =>
                d["PlannedByName"] == "Ann" && d["MealCount"] == "2" && d["Dates"] == "04.05.2026 – 05.05.2026"),
            Arg.Any<CancellationToken>());
    }
}
