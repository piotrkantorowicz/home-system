namespace Household.Application.Queries.GetPreferences;

using Shared.Abstractions.Cqrs;

/// <summary>Reads the preferences of the signed-in account.</summary>
/// <param name="AuthSubject">The subject claim of the account.</param>
public sealed record GetPreferencesQuery(string AuthSubject) : IQuery<PreferencesDto>;
