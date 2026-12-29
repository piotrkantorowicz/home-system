namespace Notifications.IntegrationTests.EventHandlers;

using DietPlanner.Contracts.Events;
using Household.Contracts.Events;
using Microsoft.Extensions.DependencyInjection;
using Notifications.Application.Templates;
using Notifications.Infrastructure.Queries;
using Notifications.IntegrationTests.Infrastructure;
using Npgsql;
using Shared.Abstractions.Messaging;

/// <summary>The text that is stored and sent when an event arrives, from the real handlers, templates and dispatcher.</summary>
[Collection(NotificationsDatabaseCollectionDefinition.Name)]
public sealed class StoredTextTests(NotificationsPostgresFixture fixture) : IDisposable
{
    private static readonly DateTime Noon = new(2026, 5, 1, 12, 0, 0, DateTimeKind.Utc);

    private readonly NotificationsApiFactory _factory = new(fixture.ConnectionString);

    /// <summary>Disposes the application factory created for this test instance.</summary>
    public void Dispose() => _factory.Dispose();

    /// <summary>Each handler supplies every placeholder that the text of its message uses, in both languages.</summary>
    [Theory]
    [InlineData("en", "Water break")]
    [InlineData("pl", "Przerwa na wodę")]
    public async Task HandleAsync_EveryKindOfMessage_LeavesNoPlaceholder(string language, string waterTitle)
    {
        var userId = $"auth|{Guid.NewGuid():N}";

        await HandleAsync(new MealReminderDueIntegrationEvent(Guid.NewGuid(), Noon, userId, language, Guid.NewGuid(), "lunch", Noon));
        await HandleAsync(new MealMissedIntegrationEvent(Guid.NewGuid(), Noon, userId, language, Guid.NewGuid(), "lunch", Noon));
        await HandleAsync(new WaterReminderDueIntegrationEvent(Guid.NewGuid(), Noon, userId, language));
        await HandleAsync(new WeeklySummaryDueIntegrationEvent(Guid.NewGuid(), Noon, userId, language,
            new DateOnly(2026, 4, 24), new DateOnly(2026, 4, 30), 14000, 14700, 2.1m, -0.4m, 18, 21));
        await HandleAsync(new GoalMilestoneReachedIntegrationEvent(Guid.NewGuid(), Noon, userId, language, "Weight", "70.5 kg", 70.5m));
        await HandleAsync(new HouseholdInvitationReceivedIntegrationEvent(Guid.NewGuid(), Noon, userId, language, Guid.NewGuid(), "Oak Street", "Ann"));
        await HandleAsync(new HouseholdInvitationAcceptedIntegrationEvent(Guid.NewGuid(), Noon, userId, language, Guid.NewGuid(), "Oak Street", "Ben"));
        await HandleAsync(new HouseholdInvitationDeclinedIntegrationEvent(Guid.NewGuid(), Noon, userId, language, Guid.NewGuid(), "Oak Street", "ben@example.com"));

        await HandleAsync(new MealsPlannedIntegrationEvent(Guid.NewGuid(), Noon, userId, language, "Ann", 3, new DateOnly(2026, 5, 4), new DateOnly(2026, 5, 10)));

        IReadOnlyList<NotificationListRow> stored = await StoredRowsAsync(userId);

        stored.Count.ShouldBe(9);
        stored.ShouldAllBe(text => !text.Title.Contains("{{") && !text.Body.Contains("{{"));
        stored.ShouldContain(text => text.Title == waterTitle);
    }

    /// <summary>A meal message names the local time of the meal, as sent and again when the inbox builds the text.</summary>
    [Theory]
    [InlineData("en")]
    [InlineData("pl")]
    public async Task HandleAsync_MealMessages_ShowTheLocalTimeAsSentAndInTheInbox(string language)
    {
        var userId = $"auth|{Guid.NewGuid():N}";
        DateTimeOffset planned = new(2026, 7, 15, 12, 0, 0, TimeSpan.FromHours(2));

        await HandleAsync(new MealReminderDueIntegrationEvent(Guid.NewGuid(), Noon, userId, language, Guid.NewGuid(), "lunch", planned));
        await HandleAsync(new MealMissedIntegrationEvent(Guid.NewGuid(), Noon, userId, language, Guid.NewGuid(), "lunch", planned));

        IReadOnlyList<NotificationListRow> stored = await StoredRowsAsync(userId);
        var localizer = new NotificationTextLocalizer(new NotificationTemplateRegistry());

        stored.Count.ShouldBe(2);
        stored.ShouldAllBe(row => row.Body.Contains("12:00"));
        stored.ShouldAllBe(row => localizer.Localize(row, language).Body == row.Body);
    }

    /// <summary>An invitation message reads the same when it is sent and when the inbox builds the text from what was stored.</summary>
    [Theory]
    [InlineData("en")]
    [InlineData("pl")]
    public async Task HandleAsync_InvitationMessages_ReadTheSameInTheInbox(string language)
    {
        var userId = $"auth|{Guid.NewGuid():N}";

        await HandleAsync(new HouseholdInvitationReceivedIntegrationEvent(Guid.NewGuid(), Noon, userId, language, Guid.NewGuid(), "Oak Street", "Ann"));
        await HandleAsync(new HouseholdInvitationAcceptedIntegrationEvent(Guid.NewGuid(), Noon, userId, language, Guid.NewGuid(), "Oak Street", "Ben"));
        await HandleAsync(new HouseholdInvitationDeclinedIntegrationEvent(Guid.NewGuid(), Noon, userId, language, Guid.NewGuid(), "Oak Street", "ben@example.com"));

        IReadOnlyList<NotificationListRow> stored = await StoredRowsAsync(userId);
        var localizer = new NotificationTextLocalizer(new NotificationTemplateRegistry());

        stored.Count.ShouldBe(3);
        stored.ShouldAllBe(row => row.Body.Contains("Oak Street"));
        // Without the stored text, so an unread payload cannot pass by returning the original.
        foreach (var row in stored)
            localizer.Localize(row with { Title = "", Body = "" }, language).Body.ShouldBe(row.Body);
    }

    /// <summary>A message about planned meals reads the same when it is sent and in the inbox, and names a single day once.</summary>
    [Theory]
    [InlineData("en", 4, "Planned by Ann. Number of meals: 3. Date: 4 May 2026.")]
    [InlineData("en", 10, "Planned by Ann. Number of meals: 3. Date: 4 May 2026 – 10 May 2026.")]
    [InlineData("pl", 4, "Planuje: Ann. Liczba posiłków: 3. Termin: 04.05.2026.")]
    [InlineData("pl", 10, "Planuje: Ann. Liczba posiłków: 3. Termin: 04.05.2026 – 10.05.2026.")]
    public async Task HandleAsync_PlannedMeals_ReadsTheSameInTheInbox(string language, int lastDay, string body)
    {
        var userId = $"auth|{Guid.NewGuid():N}";

        await HandleAsync(new MealsPlannedIntegrationEvent(Guid.NewGuid(), Noon, userId, language, "Ann", 3,
            new DateOnly(2026, 5, 4), new DateOnly(2026, 5, lastDay)));

        var stored = (await StoredRowsAsync(userId)).ShouldHaveSingleItem();
        var localizer = new NotificationTextLocalizer(new NotificationTemplateRegistry());
        stored.Body.ShouldBe(body);
        // Without the stored text, so an unread payload cannot pass by returning the original.
        localizer.Localize(stored with { Title = "", Body = "" }, language).Body.ShouldBe(body);
    }

    private async Task HandleAsync<TEvent>(TEvent @event)
        where TEvent : class, IIntegrationEvent
    {
        await using var scope = _factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<IIntegrationEventHandler<TEvent>>()
            .HandleAsync(@event, TestContext.Current.CancellationToken);
    }

    private async Task<IReadOnlyList<NotificationListRow>> StoredRowsAsync(string userId)
    {
        await using var connection = new NpgsqlConnection(fixture.ConnectionString);
        await connection.OpenAsync(TestContext.Current.CancellationToken);
        await using var command = new NpgsqlCommand(
            "SELECT id, type, title, body, payload::text, created_at FROM notifications WHERE user_id = $1", connection);
        command.Parameters.AddWithValue(userId);
        await using var reader = await command.ExecuteReaderAsync(TestContext.Current.CancellationToken);

        List<NotificationListRow> rows = [];
        while (await reader.ReadAsync(TestContext.Current.CancellationToken))
            rows.Add(new NotificationListRow(reader.GetGuid(0), reader.GetString(1), reader.GetString(2),
                reader.GetString(3), reader.GetString(4), reader.GetDateTime(5), ReadAt: null));
        return rows;
    }
}
