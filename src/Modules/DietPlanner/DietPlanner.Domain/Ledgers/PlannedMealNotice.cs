namespace DietPlanner.Domain.Ledgers;

using DietPlanner.Domain.ValueObjects;

/// <summary>
/// A meal that somebody planned for another person, who has not been told yet. NOT a DDD aggregate root: a flat row
/// that waits until the planner is done, so that several meals become one message, and is then removed.
/// </summary>
public sealed class PlannedMealNotice
{
    private PlannedMealNotice() { }

    /// <summary>Records that the person still has to be told about the meal.</summary>
    /// <param name="mealEntryId">The planned meal.</param>
    /// <param name="personId">Whom the meal is for.</param>
    /// <param name="plannedByPersonId">Who planned it.</param>
    /// <param name="createdAtUtc">When it was planned, UTC.</param>
    /// <exception cref="ArgumentNullException"><paramref name="mealEntryId"/> is null.</exception>
    public static PlannedMealNotice Create(MealEntryId mealEntryId, Guid personId, Guid plannedByPersonId, DateTime createdAtUtc)
    {
        ArgumentNullException.ThrowIfNull(mealEntryId);
        return new PlannedMealNotice
        {
            MealEntryId = mealEntryId,
            PersonId = personId,
            PlannedByPersonId = plannedByPersonId,
            CreatedAt = createdAtUtc
        };
    }

    /// <summary>The planned meal; the key.</summary>
    public MealEntryId MealEntryId { get; private init; } = default!;
    /// <summary>Whom the meal is for.</summary>
    public Guid PersonId { get; private init; }
    /// <summary>Who planned it.</summary>
    public Guid PlannedByPersonId { get; private init; }
    /// <summary>When it was planned, UTC.</summary>
    public DateTime CreatedAt { get; private init; }
}
