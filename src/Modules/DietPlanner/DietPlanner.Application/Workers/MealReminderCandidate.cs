namespace DietPlanner.Application.Workers;

internal sealed record MealReminderCandidate(
    Guid PersonId,
    Guid MealEntryId,
    string MealSlotName,
    DateTimeOffset PlannedAt);
