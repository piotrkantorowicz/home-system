namespace Household.Domain.ValueObjects;

/// <summary>
/// Preferences belong to a login, so their id is the Authentik subject and not a <see cref="PersonId"/>: they exist
/// without a person or a household, and they follow the login when it takes over a managed profile.
/// </summary>
/// <param name="AuthSubject">The subject claim of the account.</param>
public sealed record UserPreferencesId(string AuthSubject);
