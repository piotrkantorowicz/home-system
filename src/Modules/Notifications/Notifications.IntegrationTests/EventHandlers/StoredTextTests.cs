namespace Notifications.IntegrationTests.EventHandlers;

using DietPlanner.Contracts.Events;
using Microsoft.Extensions.DependencyInjection;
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

        IReadOnlyList<(string Title, string Body)> stored = await StoredTextsAsync(userId);

        stored.Count.ShouldBe(5);
        stored.ShouldAllBe(text => !text.Title.Contains("{{") && !text.Body.Contains("{{"));
        stored.ShouldContain(text => text.Title == waterTitle);
    }

    private async Task HandleAsync<TEvent>(TEvent @event)
        where TEvent : class, IIntegrationEvent
    {
        await using var scope = _factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<IIntegrationEventHandler<TEvent>>()
            .HandleAsync(@event, TestContext.Current.CancellationToken);
    }

    private async Task<IReadOnlyList<(string Title, string Body)>> StoredTextsAsync(string userId)
    {
        await using var connection = new NpgsqlConnection(fixture.ConnectionString);
        await connection.OpenAsync(TestContext.Current.CancellationToken);
        await using var command = new NpgsqlCommand("SELECT title, body FROM notifications WHERE user_id = $1", connection);
        command.Parameters.AddWithValue(userId);
        await using var reader = await command.ExecuteReaderAsync(TestContext.Current.CancellationToken);

        List<(string Title, string Body)> texts = [];
        while (await reader.ReadAsync(TestContext.Current.CancellationToken))
            texts.Add((reader.GetString(0), reader.GetString(1)));
        return texts;
    }
}
