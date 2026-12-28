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
    /// <summary>A stored value that the app no longer offers is returned as not chosen.</summary>
    internal static PreferencesDto From(UserPreferences? preferences) => new(
        Known(preferences?.Language, PreferenceValues.Languages),
        Known(preferences?.Theme, PreferenceValues.Themes),
        Known(preferences?.Palette, PreferenceValues.Palettes),
        Known(preferences?.EnergyUnit, PreferenceValues.EnergyUnits),
        Known(preferences?.WeightUnit, PreferenceValues.WeightUnits),
        Known(preferences?.VolumeUnit, PreferenceValues.VolumeUnits),
        Known(preferences?.WeekStart, PreferenceValues.WeekStarts),
        preferences?.ThinSpaceThousands);

    private static string? Known(string? value, IReadOnlyList<string> offered)
        => value is not null && offered.Contains(value) ? value : null;
}
