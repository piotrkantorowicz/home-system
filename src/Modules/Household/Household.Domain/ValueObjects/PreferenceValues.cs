namespace Household.Domain.ValueObjects;

/// <summary>The values the app offers for each preference. A change in the UI's lists is a change here.</summary>
public static class PreferenceValues
{
    /// <summary>Interface languages.</summary>
    public static IReadOnlyList<string> Languages { get; } = ["en", "pl"];

    /// <summary>Light, dark, or the device's own.</summary>
    public static IReadOnlyList<string> Themes { get; } = ["light", "dark", "system"];

    /// <summary>Colour palettes.</summary>
    public static IReadOnlyList<string> Palettes { get; } = ["lime", "lilac", "peach", "ocean"];

    /// <summary>Units of energy.</summary>
    public static IReadOnlyList<string> EnergyUnits { get; } = ["kcal", "kJ"];

    /// <summary>Units of body weight.</summary>
    public static IReadOnlyList<string> WeightUnits { get; } = ["kg", "lb"];

    /// <summary>Units of volume.</summary>
    public static IReadOnlyList<string> VolumeUnits { get; } = ["ml", "L", "oz"];

    /// <summary>The first day of a week.</summary>
    public static IReadOnlyList<string> WeekStarts { get; } = ["monday", "sunday"];
}
