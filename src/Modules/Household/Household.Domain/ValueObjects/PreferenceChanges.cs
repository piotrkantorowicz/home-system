namespace Household.Domain.ValueObjects;

/// <summary>A set of preferences to save; <see langword="null"/> leaves that one as it is.</summary>
/// <param name="Language">Interface language.</param>
/// <param name="Theme">Light, dark or system.</param>
/// <param name="Palette">Colour palette.</param>
/// <param name="EnergyUnit">Unit of energy.</param>
/// <param name="WeightUnit">Unit of body weight.</param>
/// <param name="VolumeUnit">Unit of volume.</param>
/// <param name="WeekStart">First day of the week.</param>
/// <param name="ThinSpaceThousands">Whether thousands are separated by a thin space.</param>
public sealed record PreferenceChanges(
    string? Language,
    string? Theme,
    string? Palette,
    string? EnergyUnit,
    string? WeightUnit,
    string? VolumeUnit,
    string? WeekStart,
    bool? ThinSpaceThousands)
{
    /// <summary>Whether there is nothing to save.</summary>
    public bool IsEmpty => this == new PreferenceChanges(null, null, null, null, null, null, null, null);
}
