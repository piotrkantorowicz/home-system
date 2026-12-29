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

    /// <summary>Goal milestone body is rendered from numeric target, with a decimal comma.</summary>
    /// <param name="stored">The number in the payload.</param>
    /// <param name="expected">The number in the text.</param>
    [Theory]
    [InlineData("75", "75")]
    [InlineData("75.00", "75")]
    [InlineData("70.5", "70,5")]
    [InlineData("70.50", "70,5")]
    [InlineData("70.55", "70,55")]
    public void Localize_PolishGoalMilestone_RendersValue(string stored, string expected)
    {
        var row = new NotificationListRow(Guid.CreateVersion7(), "GoalMilestone", "Goal reached",
            "Reached target weight of 75 kg", $$"""{"Value":{{stored}}}""", CreatedAt, null);

        var result = _sut.Localize(row, "pl");

        result.Title.ShouldBe("Cel osiągnięty");
        result.Body.ShouldBe($"Osiągnięto docelową masę ciała {expected} kg.");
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
    [InlineData("HouseholdInvitationReceived", """{"HouseholdName":"Oak Street","InvitedByName":"Ann"}""",
        "Household invitation", "Ann invited you to join the household Oak Street.")]
    [InlineData("HouseholdInvitationAccepted", """{"HouseholdName":"Oak Street","InviteeName":"Ben"}""",
        "Invitation accepted", "Ben joined the household Oak Street.")]
    [InlineData("HouseholdInvitationDeclined", """{"HouseholdName":"Oak Street","InviteeName":"ben@example.com"}""",
        "Invitation declined", "The invitation to the household Oak Street was declined: ben@example.com.")]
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

    /// <summary>An invitation message that was written in English is shown in Polish to somebody who reads the app in Polish.</summary>
    /// <param name="type">Kind of message.</param>
    /// <param name="payload">What was stored with it.</param>
    /// <param name="title">The Polish title.</param>
    /// <param name="body">The Polish text.</param>
    [Theory]
    [InlineData("HouseholdInvitationReceived", """{"HouseholdName":"Dębowa","InvitedByName":"Anna"}""",
        "Zaproszenie do domu", "Masz zaproszenie do domu „Dębowa”. Wysyła je: Anna.")]
    [InlineData("HouseholdInvitationAccepted", """{"HouseholdName":"Dębowa","InviteeName":"Jan"}""",
        "Zaproszenie przyjęte", "Nowa osoba w domu „Dębowa”: Jan.")]
    [InlineData("HouseholdInvitationDeclined", """{"HouseholdName":"Dębowa","InviteeName":"jan@example.com"}""",
        "Zaproszenie odrzucone", "Zaproszenie do domu „Dębowa” zostało odrzucone: jan@example.com.")]
    public void Localize_PolishReaderOfAnInvitationMessage_RendersPolish(string type, string payload, string title, string body)
    {
        var row = new NotificationListRow(Guid.CreateVersion7(), type, "Title", "Text", payload, CreatedAt, null);

        var result = _sut.Localize(row, "pl");

        result.Title.ShouldBe(title);
        result.Body.ShouldBe(body);
    }

    /// <summary>An invitation message whose stored values are incomplete keeps its text.</summary>
    [Fact]
    public void Localize_InvitationWithoutTheInviter_KeepsStoredText()
    {
        var row = new NotificationListRow(Guid.CreateVersion7(), "HouseholdInvitationReceived", "Title", "Text",
            """{"HouseholdName":"Oak Street"}""", CreatedAt, null);

        _sut.Localize(row, "en").Body.ShouldBe("Text");
    }

    /// <summary>A message about planned meals is shown in the language of the reader, whatever it was written in.</summary>
    /// <param name="locale">Language of the reader.</param>
    /// <param name="title">The title.</param>
    /// <param name="body">The text.</param>
    [Theory]
    [InlineData("en", "Meals planned for you", "Planned by Ann. Number of meals: 2. Date: 4 May 2026 – 5 May 2026.")]
    [InlineData("pl", "Zaplanowane dla Ciebie posiłki", "Planuje: Ann. Liczba posiłków: 2. Termin: 04.05.2026 – 05.05.2026.")]
    public void Localize_PlannedMeals_RendersInTheReadersLanguage(string locale, string title, string body)
    {
        var row = new NotificationListRow(Guid.CreateVersion7(), "MealsPlanned", "Title", "Text",
            """{"PlannedByName":"Ann","MealCount":2,"FirstDate":"2026-05-04","LastDate":"2026-05-05"}""", CreatedAt, null);

        var result = _sut.Localize(row, locale);

        result.Title.ShouldBe(title);
        result.Body.ShouldBe(body);
    }

    /// <summary>A message about planned meals whose stored values are incomplete or unreadable keeps its text.</summary>
    /// <param name="payload">What was stored with it.</param>
    [Theory]
    [InlineData("""{"PlannedByName":"Ann","MealCount":2,"FirstDate":"2026-05-04"}""")]
    [InlineData("""{"PlannedByName":"Ann","MealCount":2,"FirstDate":"2026-05-04","LastDate":"soon"}""")]
    [InlineData("""{"MealCount":2,"FirstDate":"2026-05-04","LastDate":"2026-05-05"}""")]
    public void Localize_PlannedMealsWithoutAllValues_KeepsStoredText(string payload)
    {
        var row = new NotificationListRow(Guid.CreateVersion7(), "MealsPlanned", "Title", "Text", payload, CreatedAt, null);

        _sut.Localize(row, "en").Body.ShouldBe("Text");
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
