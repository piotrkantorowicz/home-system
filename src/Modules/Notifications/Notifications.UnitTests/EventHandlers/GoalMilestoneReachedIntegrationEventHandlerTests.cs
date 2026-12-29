namespace Notifications.UnitTests.EventHandlers;

using System.Globalization;
using DietPlanner.Contracts.Events;
#pragma warning disable IDE0005 // REASON: InternalsVisibleTo prevents Roslyn from resolving internal test types.
using Notifications.Application.Dispatching;
using Notifications.Application.EventHandlers;
#pragma warning restore IDE0005
using Notifications.Domain.ValueObjects;

/// <summary>Unit tests for <c>GoalMilestoneReachedIntegrationEventHandler</c>: storage, unit of work and bus boundaries are substituted with NSubstitute.</summary>
public sealed class GoalMilestoneReachedIntegrationEventHandlerTests
{
    private readonly INotificationDispatcher _dispatcher = Substitute.For<INotificationDispatcher>();
    private readonly GoalMilestoneReachedIntegrationEventHandler _sut;

    /// <summary>Builds the system under test with substituted collaborators.</summary>
    public GoalMilestoneReachedIntegrationEventHandlerTests()
        => _sut = new GoalMilestoneReachedIntegrationEventHandler(_dispatcher);

    /// <summary><c>HandleAsync</c> dispatches goal milestone with label placeholder.</summary>
    [Fact]
    public async Task HandleAsync_DispatchesGoalMilestoneWithLabelPlaceholder()
    {
        var @event = new GoalMilestoneReachedIntegrationEvent(
            EventId: Guid.NewGuid(), OccurredAt: TestClock.UtcNow,
            UserId: "u3", Locale: "en",
            GoalKind: "WeightTarget",
            MilestoneLabel: "Reached target weight of 70 kg",
            Value: 70m);

        await _sut.HandleAsync(@event, TestContext.Current.CancellationToken);

        await _dispatcher.Received(1).DispatchAsync(
            NotificationType.GoalMilestone,
            "u3",
            "en",
            Arg.Any<string>(),
            Arg.Is<IReadOnlyDictionary<string, string>>(d =>
                d["MilestoneLabel"] == "Reached target weight of 70 kg"),
            Arg.Any<CancellationToken>());
    }

    /// <summary>The Polish text names the target itself, so the handler supplies it, whatever the culture of the server.</summary>
    [Fact]
    public async Task HandleAsync_SuppliesTheTargetWeightOfThePolishText()
    {
        var @event = new GoalMilestoneReachedIntegrationEvent(
            EventId: Guid.NewGuid(), OccurredAt: TestClock.UtcNow,
            UserId: "u3", Locale: "pl",
            GoalKind: "WeightTarget",
            MilestoneLabel: "Reached target weight of 70.5 kg",
            Value: 70.5m);
        var culture = CultureInfo.CurrentCulture;
        CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("pl-PL");
        try
        {
            await _sut.HandleAsync(@event, TestContext.Current.CancellationToken);
        }
        finally
        {
            CultureInfo.CurrentCulture = culture;
        }

        await _dispatcher.Received(1).DispatchAsync(
            NotificationType.GoalMilestone,
            "u3",
            "pl",
            Arg.Any<string>(),
            Arg.Is<IReadOnlyDictionary<string, string>>(d => d["TargetWeightKg"] == "70.5"),
            Arg.Any<CancellationToken>());
    }
}
