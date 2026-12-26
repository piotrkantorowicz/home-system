namespace DietPlanner.Application.Persistence;

using System.Globalization;

/// <summary>How product and recipe names are ordered, matched and searched.</summary>
public static class NameText
{
    /// <summary>PostgreSQL collation for names in a query: Polish alphabetical order, and case folding of every letter.</summary>
    public const string Collation = "pl-x-icu";

    /// <summary>The same order for names that are sorted in memory.</summary>
    public static StringComparer Order { get; } = StringComparer.Create(CultureInfo.GetCultureInfo("pl-PL"), ignoreCase: false);

    /// <summary>PostgreSQL <c>unaccent()</c>, so a search ignores accents. Callable only inside a query.</summary>
    /// <param name="text">Text to strip of accents.</param>
    /// <returns>Never returns; the query translates the call to SQL.</returns>
    public static string Unaccent(string text) => throw new NotSupportedException("Only translated to SQL.");
}
