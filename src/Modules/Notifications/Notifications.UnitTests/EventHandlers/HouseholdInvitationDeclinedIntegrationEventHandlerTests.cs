namespace Notifications.UnitTests.EventHandlers;

using Household.Contracts.Events;
#pragma warning disable IDE0005 // REASON: InternalsVisibleTo prevents Roslyn from resolving internal test types.
using Notifications.Application.Dispatching;
using Notifications.Application.EventHandlers;
#pragma warning restore IDE0005
using Notifications.Domain.ValueObjects;

/// <summary>Unit tests for <c>HouseholdInvitationDeclinedIntegrationEventHandler</c>: the dispatcher is substituted with NSubstitute.</summary>
public sealed class HouseholdInvitationDeclinedIntegrationEventHandlerTests
{
    /// <summary>The message goes to the account in the event, in its language, with the names that the text uses.</summary>
    [Fact]
    public async Task HandleAsync_DispatchesToTheRecipientWithTheNames()
    {
        var dispatcher = Substitute.For<INotificationDispatcher>();
        var invitationId = Guid.NewGuid();

        await new HouseholdInvitationDeclinedIntegrationEventHandler(dispatcher).HandleAsync(
            new HouseholdInvitationDeclinedIntegrationEvent(
                EventId: Guid.NewGuid(), OccurredAt: TestClock.UtcNow,
                UserId: "u1", Locale: "pl",
                InvitationId: invitationId, HouseholdName: "Oak Street", InviteeName: "ben@example.com"),
            TestContext.Current.CancellationToken);

        await dispatcher.Received(1).DispatchAsync(
            NotificationType.HouseholdInvitationDeclined,
            "u1",
            "pl",
            Arg.Is<string>(payload => payload.Contains(invitationId.ToString())),
            Arg.Is<IReadOnlyDictionary<string, string>>(d =>
                d["HouseholdName"] == "Oak Street" && d["InviteeName"] == "ben@example.com"),
            Arg.Any<CancellationToken>());
    }
}
