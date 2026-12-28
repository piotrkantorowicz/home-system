namespace Household.Application.Queries.GetPreferences;

using Household.Domain.Aggregates;
using Household.Domain.ValueObjects;

/// <summary>The preferences of an account; <see langword="null"/> where it has not chosen.</summary>
/// <param name="Language">Interface language.</param>
/// <param name="Theme">Light, dark or system.</param>
/// <param name="Palette">Colour palette.</param>
/// <param name="EnergyUnit">Unit of energy.</param>
/// <param name="WeightUnit">Unit of body weight.</param>
/// <param name="VolumeUnit">Unit of volume.</param>
/// <param name="WeekStart">First day of the week.</param>
/// <param name="ThinSpaceThousands">Whether thousands are separated by a thin space.</param>
public sealed record PreferencesDto(
    string? Language,
    string? Theme,
    string? Palette,
    string? EnergyUnit,
    string? WeightUnit,
    string? VolumeUnit,
    string? WeekStart,
    bool? ThinSpaceThousands)
{
    internal static PreferencesDto Nothing { get; } = new(null, null, null, null, null, null, null, null);

    internal static PreferencesDto From(UserPreferences? preferences) => preferences is null
        ? Nothing
        : new PreferencesDto(
            preferences.Language,
            preferences.Theme,
            preferences.Palette,
            preferences.EnergyUnit,
            preferences.WeightUnit,
            preferences.VolumeUnit,
            preferences.WeekStart,
            preferences.ThinSpaceThousands).OfferedOnly();

    /// <summary>A stored value that the app no longer offers is returned as not chosen.</summary>
    internal PreferencesDto OfferedOnly() => new(
        Known(Language, PreferenceValues.Languages),
        Known(Theme, PreferenceValues.Themes),
        Known(Palette, PreferenceValues.Palettes),
        Known(EnergyUnit, PreferenceValues.EnergyUnits),
        Known(WeightUnit, PreferenceValues.WeightUnits),
        Known(VolumeUnit, PreferenceValues.VolumeUnits),
        Known(WeekStart, PreferenceValues.WeekStarts),
        ThinSpaceThousands);

    private static string? Known(string? value, IReadOnlyList<string> offered)
        => value is not null && offered.Contains(value) ? value : null;
}
