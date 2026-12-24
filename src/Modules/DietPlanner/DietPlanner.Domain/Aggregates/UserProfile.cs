namespace DietPlanner.Domain.Aggregates;

using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// A user's body facts (age, gender, height, weights, activity level) — the inputs to BMR/TDEE and
/// weight prediction. One profile per user; every field is optional because users fill it in over
/// time, and calculations that need a missing field simply return nothing.
/// </summary>
public sealed class UserProfile : AggregateRoot<UserProfileId>
{
    private UserProfile() { }

    /// <summary>Creates a profile; any field may be left unknown.</summary>
    /// <param name="id">Identifier for the new profile.</param>
    /// <param name="personId">Person identifier of the owner; required.</param>
    /// <param name="dateOfBirth">Used to derive age for the BMR formula.</param>
    /// <param name="gender">Selects the BMR constant.</param>
    /// <param name="heightCm">Height in centimetres.</param>
    /// <param name="currentWeightKg">Latest known weight in kilograms; kept in sync by weight entries.</param>
    /// <param name="targetWeightKg">Weight the user is aiming for, in kilograms.</param>
    /// <param name="activityLevel">Selects the TDEE multiplier.</param>
    /// <exception cref="ArgumentException"><paramref name="personId"/> is empty.</exception>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public static UserProfile Create(
        UserProfileId id,
        Guid personId,
        DateOnly? dateOfBirth,
        Gender? gender,
        decimal? heightCm,
        decimal? currentWeightKg,
        decimal? targetWeightKg,
        ActivityLevel? activityLevel,
        DateTime now)
    {
        if (personId == Guid.Empty)
            throw new ArgumentException("PersonId is required.", nameof(personId));

        return new UserProfile
        {
            Id = id,
            PersonId = personId,
            DateOfBirth = dateOfBirth,
            Gender = gender,
            HeightCm = heightCm,
            CurrentWeightKg = currentWeightKg,
            TargetWeightKg = targetWeightKg,
            ActivityLevel = activityLevel,
            CreatedAt = now
        };
    }

    /// <summary>Person identifier of the owner.</summary>
    public Guid PersonId { get; private set; }
    /// <summary>Date of birth, if provided; age is derived from it.</summary>
    public DateOnly? DateOfBirth { get; private set; }
    /// <summary>Gender for the BMR formula, if provided.</summary>
    public Gender? Gender { get; private set; }
    /// <summary>Height in centimetres, if provided.</summary>
    public decimal? HeightCm { get; private set; }
    /// <summary>Latest known weight in kilograms; updated whenever a newer weight entry is logged.</summary>
    public decimal? CurrentWeightKg { get; private set; }
    /// <summary>Weight the user is aiming for, in kilograms, if set.</summary>
    public decimal? TargetWeightKg { get; private set; }
    /// <summary>When the current target weight was reached, UTC; <see langword="null"/> until then.</summary>
    public DateTime? TargetWeightReachedAt { get; private set; }
    /// <summary>Activity level for the TDEE multiplier, if provided.</summary>
    public ActivityLevel? ActivityLevel { get; private set; }
    /// <summary>Creation time, UTC.</summary>
    public DateTime CreatedAt { get; private set; }
    /// <summary>Time of the last change, UTC; <see langword="null"/> if never changed.</summary>
    public DateTime? UpdatedAt { get; private set; }

    /// <summary>
    /// Replaces every field at once; pass <see langword="null"/> to clear one. A different target
    /// weight can be reached again.
    /// </summary>
    /// <param name="dateOfBirth">New date of birth.</param>
    /// <param name="gender">New gender.</param>
    /// <param name="heightCm">New height in centimetres.</param>
    /// <param name="currentWeightKg">New current weight in kilograms.</param>
    /// <param name="targetWeightKg">New target weight in kilograms.</param>
    /// <param name="activityLevel">New activity level.</param>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public void Update(
        DateOnly? dateOfBirth,
        Gender? gender,
        decimal? heightCm,
        decimal? currentWeightKg,
        decimal? targetWeightKg,
        ActivityLevel? activityLevel,
        DateTime now)
    {
        if (targetWeightKg != TargetWeightKg)
            TargetWeightReachedAt = null;

        DateOfBirth = dateOfBirth;
        Gender = gender;
        HeightCm = heightCm;
        CurrentWeightKg = currentWeightKg;
        TargetWeightKg = targetWeightKg;
        ActivityLevel = activityLevel;
        UpdatedAt = now;
    }

    /// <summary>Sets only the current weight — called when the newest weight entry changes.</summary>
    /// <param name="weightKg">The latest weight, or <see langword="null"/> when no entries remain.</param>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public void UpdateCurrentWeight(decimal? weightKg, DateTime now)
    {
        CurrentWeightKg = weightKg;
        UpdatedAt = now;
    }

    /// <summary>
    /// Records that the target weight was reached, if this weigh-in is what reaches it: it is the
    /// newest by date, and the weight moved from one side of the target to it or past it since the
    /// entry before. The first entry has nothing to move from, and a target counts only once.
    /// </summary>
    /// <param name="date">The day of the weigh-in.</param>
    /// <param name="weightKg">The weight of the weigh-in in kilograms.</param>
    /// <param name="latestOther">The newest entry apart from this one, or <see langword="null"/> when there is none.</param>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    /// <returns><see langword="true"/> when the target has just been reached.</returns>
    public bool TryMarkTargetWeightReached(DateOnly date, decimal weightKg, WeightEntry? latestOther, DateTime now)
    {
        if (TargetWeightKg is not { } target || TargetWeightReachedAt is not null)
            return false;

        if (latestOther is null || latestOther.Date > date)
            return false;

        var before = latestOther.WeightKg;
        var reached = (before > target && weightKg <= target) || (before < target && weightKg >= target);
        if (!reached)
            return false;

        TargetWeightReachedAt = now;
        UpdatedAt = now;
        return true;
    }
}
