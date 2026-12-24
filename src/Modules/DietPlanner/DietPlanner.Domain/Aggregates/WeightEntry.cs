namespace DietPlanner.Domain.Aggregates;

using DietPlanner.Domain.Events;
using DietPlanner.Domain.Exceptions;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// One weigh-in: a user's weight on a calendar day (at most one per day, enforced by the command).
/// Weight must be between 1 and 600 kg and the day cannot be in the future
/// (see <see cref="IsFutureDate"/>). Creating or changing
/// an entry raises <see cref="WeightEntryAddedDomainEvent"/> so the profile's current weight and the
/// goal milestone are re-evaluated.
/// </summary>
public sealed class WeightEntry : AggregateRoot<WeightEntryId>
{
    private WeightEntry() { }

    /// <summary>Records a weigh-in and raises <see cref="WeightEntryAddedDomainEvent"/>.</summary>
    /// <param name="id">Identifier for the new entry.</param>
    /// <param name="personId">Person identifier of the owner; required.</param>
    /// <param name="date">The day of the weigh-in; not a future date by <see cref="IsFutureDate"/>.</param>
    /// <param name="weightKg">Weight in kilograms, 1–600.</param>
    /// <exception cref="ArgumentException"><paramref name="personId"/> is empty.</exception>
    /// <exception cref="DietPlannerDomainException">The weight is out of range or the date is in the future.</exception>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public static WeightEntry Create(WeightEntryId id, Guid personId, DateOnly date, decimal weightKg, DateTime now)
    {
        if (personId == Guid.Empty)
            throw new ArgumentException("PersonId is required.", nameof(personId));
        EnsureValidWeight(weightKg);
        EnsureNotFutureDate(date, now);

        var entry = new WeightEntry
        {
            Id = id,
            PersonId = personId,
            Date = date,
            WeightKg = weightKg,
            CreatedAt = now,
        };

        entry.RaiseDomainEvent(new WeightEntryAddedDomainEvent(personId, weightKg, date));
        return entry;
    }

    /// <summary>Person identifier of the owner.</summary>
    public Guid PersonId { get; private set; }
    /// <summary>The day of the weigh-in.</summary>
    public DateOnly Date { get; private set; }
    /// <summary>Weight in kilograms.</summary>
    public decimal WeightKg { get; private set; }
    /// <summary>Creation time, UTC.</summary>
    public DateTime CreatedAt { get; private set; }
    /// <summary>Time of the last <see cref="ChangeWeight"/>, UTC; <see langword="null"/> if never changed.</summary>
    public DateTime? UpdatedAt { get; private set; }

    /// <summary>Corrects the recorded weight and raises <see cref="WeightEntryAddedDomainEvent"/> again.</summary>
    /// <param name="newWeightKg">Corrected weight in kilograms, 1–600.</param>
    /// <exception cref="DietPlannerDomainException">The weight is out of range.</exception>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public void ChangeWeight(decimal newWeightKg, DateTime now)
    {
        EnsureValidWeight(newWeightKg);
        WeightKg = newWeightKg;
        UpdatedAt = now;
        RaiseDomainEvent(new WeightEntryAddedDomainEvent(PersonId, newWeightKg, Date));
    }

    /// <summary>Whether <paramref name="date"/> is too late for a weigh-in logged at <paramref name="now"/>.</summary>
    /// <param name="date">The day of the weigh-in, in the caller's calendar.</param>
    /// <param name="now">Current time, UTC.</param>
    public static bool IsFutureDate(DateOnly date, DateTime now)
        // In the zone furthest ahead, today is at most one day after the UTC day.
        => date > DateOnly.FromDateTime(now).AddDays(1);

    private static void EnsureValidWeight(decimal weightKg)
    {
        if (weightKg is < InputLimits.MinWeightKg or > InputLimits.MaxWeightKg)
            throw new DietPlannerDomainException(
                $"Weight must be between {InputLimits.MinWeightKg} and {InputLimits.MaxWeightKg} kg.");
    }

    private static void EnsureNotFutureDate(DateOnly date, DateTime now)
    {
        if (IsFutureDate(date, now))
            throw new DietPlannerDomainException("Weight entry date cannot be in the future.");
    }
}
