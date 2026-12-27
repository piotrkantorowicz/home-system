namespace Budget.Application.Queries.ListExpenses;

using System.Text.RegularExpressions;
using Budget.Domain.ValueObjects;

/// <summary>
/// Reads a search text as an amount, by the rules of the amount fields in the web app: a decimal point or
/// comma, and separators between the thousands. A text that could mean two amounts (<c>1.234</c>) is not one.
/// </summary>
internal static partial class SearchAmount
{
    /// <summary>Reads <c>12,5</c>, <c>1 234,50</c>, <c>1.234,50</c>, <c>1,234.50</c> or <c>1.234.567</c>.</summary>
    /// <param name="text">The trimmed search text.</param>
    /// <param name="money">The amount on success.</param>
    /// <returns>Whether <paramref name="text"/> was a valid positive amount.</returns>
    public static bool TryParse(string text, out Money money)
    {
        money = default;
        var match = AmountPattern().Match(text);
        if (!match.Success) return false;

        var whole = string.Concat(match.Groups["whole"].Value.Where(char.IsAsciiDigit));
        var decimals = match.Groups["decimals"];
        return Money.TryParsePositive(decimals.Success ? $"{whole}.{decimals.Value}" : whole, out money);
    }

    // In order: no separators; one ordinary, no-break, narrow no-break or thin space; points with a decimal
    // comma; commas with a decimal point; two or more points or commas, which can only be thousands.
    [GeneratedRegex(
        @"^(?:(?<whole>[0-9]+)(?:[.,](?<decimals>[0-9]{1,2}))?"
        + @"|(?<whole>[1-9][0-9]{0,2}(?:[ \u00a0\u202f\u2009][0-9]{3})+)(?:[.,](?<decimals>[0-9]{1,2}))?"
        + @"|(?<whole>[1-9][0-9]{0,2}(?:\.[0-9]{3})+),(?<decimals>[0-9]{1,2})"
        + @"|(?<whole>[1-9][0-9]{0,2}(?:,[0-9]{3})+)\.(?<decimals>[0-9]{1,2})"
        + @"|(?<whole>[1-9][0-9]{0,2}(?:(?:\.[0-9]{3}){2,}|(?:,[0-9]{3}){2,})))\z")]
    private static partial Regex AmountPattern();
}
