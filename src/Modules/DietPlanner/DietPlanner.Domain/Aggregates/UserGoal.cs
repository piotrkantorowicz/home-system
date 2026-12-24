namespace DietPlanner.Domain.Aggregates;

using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// A user's daily nutrition targets. One goal per user. The target weight people enter, and whether
/// it was reached, belong to <see cref="UserProfile"/>.
/// </summary>
public sealed class UserGoal : AggregateRoot<UserGoalId>
{
    private UserGoal() { }

    /// <summary>Creates a goal; any target may be left unset.</summary>
    /// <param name="id">Identifier for the new goal.</param>
    /// <param name="personId">Person identifier of the owner; required.</param>
    /// <param name="dailyCalorieTarget">Daily energy target in kcal.</param>
    /// <param name="proteinGrams">Daily protein target in grams.</param>
    /// <param name="carbsGrams">Daily carbohydrate target in grams.</param>
    /// <param name="fatGrams">Daily fat target in grams.</param>
    /// <param name="fiberGrams">Daily fibre target in grams.</param>
    /// <param name="targetWeightKg">Weight to reach, in kilograms.</param>
    /// <param name="planStartDate">First day of the plan; defaults to the date of <paramref name="now"/>.</param>
    /// <exception cref="ArgumentException"><paramref name="personId"/> is empty.</exception>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public static UserGoal Create(
        UserGoalId id,
        Guid personId,
        DateTime now,
        int? dailyCalorieTarget,
        decimal? proteinGrams,
        decimal? carbsGrams,
        decimal? fatGrams,
        decimal? fiberGrams,
        decimal? targetWeightKg = null,
        DateOnly? planStartDate = null)
    {
        if (personId == Guid.Empty)
            throw new ArgumentException("PersonId is required.", nameof(personId));

        return new UserGoal
        {
            Id = id,
            PersonId = personId,
            DailyCalorieTarget = dailyCalorieTarget,
            ProteinGrams = proteinGrams,
            CarbsGrams = carbsGrams,
            FatGrams = fatGrams,
            FiberGrams = fiberGrams,
            TargetWeightKg = targetWeightKg,
            PlanStartDate = planStartDate ?? DateOnly.FromDateTime(now),
            CreatedAt = now,
        };
    }

    /// <summary>Person identifier of the owner.</summary>
    public Guid PersonId { get; private set; }
    /// <summary>Daily energy target in kcal, if set.</summary>
    public int? DailyCalorieTarget { get; private set; }
    /// <summary>Daily protein target in grams, if set.</summary>
    public decimal? ProteinGrams { get; private set; }
    /// <summary>Daily carbohydrate target in grams, if set.</summary>
    public decimal? CarbsGrams { get; private set; }
    /// <summary>Daily fat target in grams, if set.</summary>
    public decimal? FatGrams { get; private set; }
    /// <summary>Daily fibre target in grams, if set.</summary>
    public decimal? FiberGrams { get; private set; }
    /// <summary>Weight to reach in kilograms, if set.</summary>
    public decimal? TargetWeightKg { get; private set; }
    /// <summary>First day of the diet plan, used to count the week of the plan.</summary>
    public DateOnly? PlanStartDate { get; private set; }
    /// <summary>Not written any more; the reached state is <see cref="UserProfile.TargetWeightReachedAt"/>.</summary>
    public DateTime? MilestoneAchievedAt { get; }
    /// <summary>Creation time, UTC.</summary>
    public DateTime CreatedAt { get; private set; }
    /// <summary>Time of the last change, UTC; <see langword="null"/> if never changed.</summary>
    public DateTime? UpdatedAt { get; private set; }

    /// <summary>Replaces every target at once; pass <see langword="null"/> to clear one.</summary>
    /// <param name="dailyCalorieTarget">New daily energy target in kcal.</param>
    /// <param name="proteinGrams">New daily protein target in grams.</param>
    /// <param name="carbsGrams">New daily carbohydrate target in grams.</param>
    /// <param name="fatGrams">New daily fat target in grams.</param>
    /// <param name="fiberGrams">New daily fibre target in grams.</param>
    /// <param name="targetWeightKg">New target weight in kilograms.</param>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    /// <param name="planStartDate">New first day of the plan; <see langword="null"/> keeps the current one.</param>
    public void Update(
        int? dailyCalorieTarget,
        decimal? proteinGrams,
        decimal? carbsGrams,
        decimal? fatGrams,
        decimal? fiberGrams,
        DateTime now,
        decimal? targetWeightKg = null,
        DateOnly? planStartDate = null)
    {
        PlanStartDate = planStartDate ?? PlanStartDate;
        DailyCalorieTarget = dailyCalorieTarget;
        ProteinGrams = proteinGrams;
        CarbsGrams = carbsGrams;
        FatGrams = fatGrams;
        FiberGrams = fiberGrams;
        TargetWeightKg = targetWeightKg;
        UpdatedAt = now;
    }
}
