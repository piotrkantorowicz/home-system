namespace Household.Application.Commands.UpdatePreferences;

using Household.Application.Queries.GetPreferences;
using Household.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

/// <summary>Saves some preferences of the signed-in account and returns all of them.</summary>
/// <param name="AuthSubject">The subject claim of the account.</param>
/// <param name="Changes">What to save.</param>
/// <param name="FillOnly">Save only what the account has not chosen yet.</param>
public sealed record UpdatePreferencesCommand(string AuthSubject, PreferenceChanges Changes, bool FillOnly)
    : ICommand<PreferencesDto>;
