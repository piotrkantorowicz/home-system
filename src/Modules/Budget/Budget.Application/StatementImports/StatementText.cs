namespace Budget.Application.StatementImports;

using System.Globalization;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;

/// <summary>Text clean-up shared by the bank profiles and the duplicate fingerprint.</summary>
internal static class StatementText
{
    /// <summary>Trims and collapses every whitespace run, including no-break spaces, to one space.</summary>
    public static string Collapse(string value) => Merchant.Collapse(value);

    /// <summary>
    /// The description form compared by the fingerprint (<c>bank-import.md</c> §4.1): collapsed,
    /// upper-case invariant, card-number masks such as <c>Nr karty 4246xx******1234</c> removed.
    /// </summary>
    public static string NormalizeForMatching(string value)
        => Merchant.NormalizeForMatching(value);

    /// <summary>
    /// The expense description proposed for a row (§5): the bank's, and for a row in another currency what the
    /// bank charged in front of it, e.g. <c>12.00 GBP</c>, because the expense itself holds only the budget's currency.
    /// </summary>
    public static string ExpenseDescription(StatementTransaction transaction)
        => transaction.IsForeignCurrency
            ? Describe(string.Create(CultureInfo.InvariantCulture, $"{Math.Abs(transaction.Amount):F2} {transaction.Currency}"), transaction.Counterparty, transaction.Title)
            : BankDescription(transaction);

    /// <summary><c>counterparty — title</c>, or whichever is present, cut to the expense description limit.</summary>
    public static string BankDescription(StatementTransaction transaction) => Describe(transaction.Counterparty, transaction.Title);

    private static string Describe(params string[] parts)
    {
        var description = string.Join(" — ", parts.Where(p => p.Length > 0));
        return description.Length <= Expense.MaxDescriptionLength ? description : description[..Expense.MaxDescriptionLength].TrimEnd();
    }

    /// <summary>
    /// The merchant a category rule is keyed on (§5.1): the counterparty, or when it is empty the title up to
    /// its first <c>/</c> (<c>KAUFLAND 6663 /GLIWICE</c> → <c>KAUFLAND 6663</c>); <see langword="null"/> when both are empty.
    /// </summary>
    public static string? MerchantKey(StatementTransaction transaction)
        => Merchant.KeyOf(RawMerchant(transaction));

    /// <summary>
    /// The merchant as shown on the expense, under the same rule as its key, in the bank's spelling and without a
    /// card number; <see langword="null"/> when the row names none.
    /// </summary>
    public static string? MerchantName(StatementTransaction transaction)
    {
        var name = Merchant.WithoutCardMask(RawMerchant(transaction));
        name = name.Length <= Merchant.MaxLength ? name : name[..Merchant.MaxLength];
        return Merchant.TryNormalize(name, out var normalized) ? normalized : null;
    }

    private static string RawMerchant(StatementTransaction transaction)
        => transaction.Counterparty.Length > 0 ? transaction.Counterparty : transaction.Title.Split('/')[0];
}
