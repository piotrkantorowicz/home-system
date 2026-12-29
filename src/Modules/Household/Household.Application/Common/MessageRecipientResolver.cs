namespace Household.Application.Common;

using Household.Domain.Abstractions;
using Household.Domain.ValueObjects;

/// <summary>
/// Finds the account and language for a message to a person. It reads through the module's repositories because it runs
/// while the change is being saved: <c>IHouseholdQueryService</c> would step out of that transaction on the same connection.
/// </summary>
internal sealed class MessageRecipientResolver(IPersonRepository persons, IUserPreferencesRepository preferences)
{
    private const string FallbackLanguage = "en";

    /// <summary>Resolves the recipient, with English when the account has chosen no language that the app offers.</summary>
    /// <param name="personId">The person to tell.</param>
    /// <param name="ct">Propagates cancellation to the storage calls.</param>
    /// <returns>The recipient, or <see langword="null"/> when the person is unknown or has no account.</returns>
    public async Task<MessageRecipient?> ResolveAsync(PersonId personId, CancellationToken ct)
    {
        var person = await persons.GetByIdAsync(personId, ct);
        if (person?.AuthSubject is not { } subject)
            return null;

        string? language = (await preferences.GetAsync(new UserPreferencesId(subject), ct))?.Language;
        return new MessageRecipient(
            subject,
            language is not null && PreferenceValues.Languages.Contains(language) ? language : FallbackLanguage);
    }
}
