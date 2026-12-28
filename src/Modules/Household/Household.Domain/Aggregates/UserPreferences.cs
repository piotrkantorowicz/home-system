namespace Household.Domain.Aggregates;

using global::Household.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// How one account wants the app to look and count, on every device. <see langword="null"/> means that the account has
/// never chosen, so each device keeps its own default.
/// </summary>
public sealed class UserPreferences : AggregateRoot<UserPreferencesId>
{
    private UserPreferences() { }

    /// <summary>Starts the preferences of an account, with nothing chosen.</summary>
    /// <param name="id">The account.</param>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public static UserPreferences Create(UserPreferencesId id, DateTime now)
    {
        ArgumentNullException.ThrowIfNull(id);
        ArgumentException.ThrowIfNullOrWhiteSpace(id.AuthSubject);

        return new UserPreferences { Id = id, UpdatedAt = now };
    }

    /// <summary>Interface language.</summary>
    public string? Language { get; private set; }
    /// <summary>Light, dark or system.</summary>
    public string? Theme { get; private set; }
    /// <summary>Colour palette.</summary>
    public string? Palette { get; private set; }
    /// <summary>Unit of energy.</summary>
    public string? EnergyUnit { get; private set; }
    /// <summary>Unit of body weight.</summary>
    public string? WeightUnit { get; private set; }
    /// <summary>Unit of volume.</summary>
    public string? VolumeUnit { get; private set; }
    /// <summary>First day of the week.</summary>
    public string? WeekStart { get; private set; }
    /// <summary>Whether thousands are separated by a thin space.</summary>
    public bool? ThinSpaceThousands { get; private set; }
    /// <summary>Time of the last save, UTC.</summary>
    public DateTime UpdatedAt { get; private set; }

    /// <summary>Saves the given preferences and leaves the others as they are.</summary>
    /// <param name="changes">What to save.</param>
    /// <param name="fillOnly">
    /// Save only what the account has not chosen yet: a device that hands over its old settings must not replace newer ones.
    /// A stored value that the app no longer offers counts as not chosen.
    /// </param>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public void Apply(PreferenceChanges changes, bool fillOnly, DateTime now)
    {
        ArgumentNullException.ThrowIfNull(changes);

        Language = Next(Language, changes.Language, PreferenceValues.Languages, fillOnly);
        Theme = Next(Theme, changes.Theme, PreferenceValues.Themes, fillOnly);
        Palette = Next(Palette, changes.Palette, PreferenceValues.Palettes, fillOnly);
        EnergyUnit = Next(EnergyUnit, changes.EnergyUnit, PreferenceValues.EnergyUnits, fillOnly);
        WeightUnit = Next(WeightUnit, changes.WeightUnit, PreferenceValues.WeightUnits, fillOnly);
        VolumeUnit = Next(VolumeUnit, changes.VolumeUnit, PreferenceValues.VolumeUnits, fillOnly);
        WeekStart = Next(WeekStart, changes.WeekStart, PreferenceValues.WeekStarts, fillOnly);
        if (changes.ThinSpaceThousands is { } thinSpace && !(fillOnly && ThinSpaceThousands.HasValue))
            ThinSpaceThousands = thinSpace;
        UpdatedAt = now;
    }

    private static string? Next(string? stored, string? sent, IReadOnlyList<string> offered, bool fillOnly)
        => sent is null || (fillOnly && stored is not null && offered.Contains(stored)) ? stored : sent;
}
