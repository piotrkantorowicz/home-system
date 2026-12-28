namespace Household.Application.Commands.UpdatePreferences;

using Household.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

internal sealed class UpdatePreferencesCommandValidator : ICommandValidator<UpdatePreferencesCommand>
{
    public IEnumerable<ValidationError> Validate(UpdatePreferencesCommand command)
    {
        if (string.IsNullOrWhiteSpace(command.AuthSubject))
            yield return new ValidationError(nameof(command.AuthSubject), "Missing subject.");

        var changes = command.Changes;
        (string Field, string? Value, IReadOnlyList<string> Offered)[] fields =
        [
            (nameof(changes.Language), changes.Language, PreferenceValues.Languages),
            (nameof(changes.Theme), changes.Theme, PreferenceValues.Themes),
            (nameof(changes.Palette), changes.Palette, PreferenceValues.Palettes),
            (nameof(changes.EnergyUnit), changes.EnergyUnit, PreferenceValues.EnergyUnits),
            (nameof(changes.WeightUnit), changes.WeightUnit, PreferenceValues.WeightUnits),
            (nameof(changes.VolumeUnit), changes.VolumeUnit, PreferenceValues.VolumeUnits),
            (nameof(changes.WeekStart), changes.WeekStart, PreferenceValues.WeekStarts),
        ];

        foreach (var (field, value, offered) in fields)
        {
            if (value is not null && !offered.Contains(value))
                yield return new ValidationError(field, $"Use one of: {string.Join(", ", offered)}.");
        }
    }
}
