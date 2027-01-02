namespace Budget.Domain.ValueObjects;

using System.Text.RegularExpressions;
using Budget.Domain.Aggregates;

/// <summary>Rules for the optional merchant of an expense: the name as shown, and the key that reports and import rules compare.</summary>
public static partial class Merchant
{
    /// <summary>Maximum length of the name as shown.</summary>
    public const int MaxLength = 80;

    /// <summary>Collapses whitespace runs to single spaces and trims; blank becomes <see langword="null"/>.</summary>
    /// <param name="value">Raw input.</param>
    /// <param name="name">The normalised name, or <see langword="null"/> when blank or refused.</param>
    /// <returns><see langword="false"/> when the name is longer than <see cref="MaxLength"/> or has control characters.</returns>
    public static bool TryNormalize(string? value, out string? name)
    {
        name = null;
        string collapsed = Collapse(value ?? "");
        if (collapsed.Length > MaxLength || collapsed.Any(char.IsControl))
            return false;

        name = collapsed.Length == 0 ? null : collapsed;
        return true;
    }

    /// <summary>
    /// The form that is compared (<c>bank-import.md</c> §5.1): collapsed, upper-case invariant, card-number masks
    /// removed, cut to the key limit. Idempotent; <see langword="null"/> when nothing is left.
    /// </summary>
    /// <param name="value">A merchant as shown, or a key.</param>
    public static string? KeyOf(string value)
    {
        string key = NormalizeForMatching(value);
        key = key.Length <= CategoryRule.MaxMerchantKeyLength ? key : key[..CategoryRule.MaxMerchantKeyLength].TrimEnd();
        return key.Length == 0 ? null : key;
    }

    /// <summary>Trims and collapses every whitespace run, including no-break spaces, to one space.</summary>
    /// <param name="value">Raw text.</param>
    public static string Collapse(string value) => Whitespace().Replace(value, " ").Trim();

    /// <summary>Collapsed, upper-case invariant, card-number masks such as <c>Nr karty 4246xx******1234</c> removed.</summary>
    /// <param name="value">Raw text.</param>
    public static string NormalizeForMatching(string value) => WithoutCardMask(Collapse(value).ToUpperInvariant());

    /// <summary>Removes card-number masks in any case and collapses what is left.</summary>
    /// <param name="value">Raw text.</param>
    public static string WithoutCardMask(string value) => Collapse(CardMask().Replace(value, " "));

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();

    [GeneratedRegex(@"(?:NR\s+KARTY:?\s*)?[0-9X]*\*{2,}[0-9X*]*", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex CardMask();
}
