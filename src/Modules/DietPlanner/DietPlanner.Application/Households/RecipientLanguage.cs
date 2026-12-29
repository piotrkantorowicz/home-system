namespace DietPlanner.Application.Households;

using Household.Contracts.Interfaces;

/// <summary>The language that a message to an account is written in.</summary>
internal static class RecipientLanguage
{
    private const string Fallback = "en";

    /// <summary>The language saved with the account, or English when it has none.</summary>
    /// <param name="households">Where the household module answers for its accounts.</param>
    /// <param name="authSubject">The account that gets the message.</param>
    /// <param name="ct">Cancels the lookup.</param>
    public static async Task<string> GetMessageLanguageAsync(
        this IHouseholdQueryService households, string authSubject, CancellationToken ct)
        => await households.GetLanguageForAccountAsync(authSubject, ct) ?? Fallback;
}
