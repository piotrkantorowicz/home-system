namespace DietPlanner.Mcp;

using Shared.Infrastructure.Web;

/// <summary>
/// The visibility an agent may give a product or recipe. Making one public shows it to everyone who uses
/// the app, so that stays a decision a person makes in the app.
/// </summary>
internal static class McpVisibility
{
    public const string CreateDescription = "Private (only the caller sees it) or Household (the caller's household sees it too); Household when omitted. Public is refused: only the app can make an item public.";
    public const string UpdateDescription = "Private (only its creator sees it) or Household (the creator's household sees it too); omit to keep the current one, Public included. Only the creator may change it. Public is refused: only the app can make an item public.";

    /// <summary>Refuses everything but the two names, because the commands behind the tools also accept Public, in any case or as a number.</summary>
    /// <param name="visibility">The tool argument.</param>
    /// <returns>The same value; <see langword="null"/> when it was left out.</returns>
    public static string? Checked(string? visibility)
        => visibility is null
            || visibility.Equals("Private", StringComparison.OrdinalIgnoreCase)
            || visibility.Equals("Household", StringComparison.OrdinalIgnoreCase)
            ? visibility
            : throw McpErrors.Failure(
                "invalid",
                "Visibility: must be Private or Household. Only the app can make an item public; when changing an item, leave visibility out to keep the current one.");
}
