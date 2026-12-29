namespace Notifications.IntegrationTests.Queries;

using Notifications.Application.Templates;
using Notifications.Infrastructure.Queries;

/// <summary>Inbox message localization from persisted notification payloads.</summary>
public sealed class NotificationTextLocalizerTests
{
    private readonly NotificationTextLocalizer _sut = new(new NotificationTemplateRegistry());
    private static readonly DateTime CreatedAt = new(2026, 5, 1, 12, 0, 0, DateTimeKind.Utc);

    /// <summary>Meal reminders use stored slot name and planned time in Polish template.</summary>
    [Fact]
    public void Localize_PolishMealReminder_RendersStoredValues()
    {
        var row = new NotificationListRow(Guid.CreateVersion7(), "MealReminder", "Time for lunch",
            "Your lunch is planned at 12:00.", """{"MealSlotName":"lunch","PlannedAt":"2026-05-01T12:00:00+02:00"}""",
            CreatedAt, null);

        var result = _sut.Localize(row, "pl");

        result.Title.ShouldBe("Czas na lunch");
        result.Body.ShouldBe("Twój posiłek lunch zaplanowano na 12:00.");
    }

    /// <summary>Goal milestone body is rendered from numeric target.</summary>
    [Fact]
    public void Localize_PolishGoalMilestone_RendersValue()
    {
        var row = new NotificationListRow(Guid.CreateVersion7(), "GoalMilestone", "Goal reached",
            "Reached target weight of 75 kg", """{"Value":75}""", CreatedAt, null);

        var result = _sut.Localize(row, "pl");

        result.Title.ShouldBe("Cel osiągnięty");
        result.Body.ShouldBe("Osiągnięto docelową masę ciała 75 kg.");
    }

    /// <summary>A message that was written in Polish is shown in English to somebody who reads the app in English.</summary>
    /// <param name="type">Kind of message.</param>
    /// <param name="payload">What was stored with it.</param>
    /// <param name="title">The English title.</param>
    /// <param name="body">The English text.</param>
    [Theory]
    [InlineData("MealReminder", """{"MealSlotName":"lunch","PlannedAt":"2026-05-01T12:00:00Z"}""",
        "Time for lunch", "Your lunch is planned at 12:00.")]
    [InlineData("MealMissed", """{"MealSlotName":"lunch","PlannedAt":"2026-05-01T12:00:00Z"}""",
        "Missed lunch", "You missed your lunch planned for 12:00.")]
    [InlineData("WaterReminder", "{}", "Water break", "Time to drink some water.")]
    [InlineData("WeeklySummary", """{"TotalKcal":12000,"TargetKcal":14000,"MealsCompleted":18,"MealsPlanned":21}""",
        "Weekly nutrition summary", "Last week: 12000 kcal of 14000 target, 18/21 meals.")]
    [InlineData("GoalMilestone", """{"MilestoneLabel":"Reached target weight of 75 kg","Value":75}""",
        "Goal reached", "Reached target weight of 75 kg")]
    public void Localize_EnglishReaderOfAPolishMessage_RendersEnglish(string type, string payload, string title, string body)
    {
        var row = new NotificationListRow(Guid.CreateVersion7(), type, "Tytuł", "Treść", payload, CreatedAt, null);

        var result = _sut.Localize(row, "en");

        result.Title.ShouldBe(title);
        result.Body.ShouldBe(body);
    }

    /// <summary>A stored goal message without the label that the English text needs keeps its text.</summary>
    [Fact]
    public void Localize_EnglishGoalMilestoneWithoutLabel_KeepsStoredText()
    {
        var row = new NotificationListRow(Guid.CreateVersion7(), "GoalMilestone", "Goal reached",
            "Reached target weight of 75 kg", """{"Value":75}""", CreatedAt, null);

        _sut.Localize(row, "en").Body.ShouldBe(row.Body);
    }

    /// <summary>Older notifications without complete payload retain stored text.</summary>
    [Fact]
    public void Localize_MissingPayload_KeepsStoredText()
    {
        var row = new NotificationListRow(Guid.CreateVersion7(), "MealReminder", "Time for lunch",
            "Your lunch is planned at 12:00.", "{}", CreatedAt, null);

        var result = _sut.Localize(row, "pl");

        result.Title.ShouldBe(row.Title);
        result.Body.ShouldBe(row.Body);
    }
}
