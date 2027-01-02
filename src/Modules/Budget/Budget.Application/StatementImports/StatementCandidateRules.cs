namespace Budget.Application.StatementImports;

/// <summary>Which parsed rows become expense candidates, and of which kind (<c>bank-import.md</c> §3).</summary>
internal static class StatementCandidateRules
{
    // ponytail: matched by substring of the bank's upper-cased operation type. Only the mBank card
    // repayment is seen in a real export (Alior has no type column); the Polish Revolut WYMIANA and
    // DOŁADOWANIE are Revolut's own terms, not yet seen in an export. Extend as real files show more.
    private static readonly string[] OwnTransferTypes = ["SPŁATA KARTY", "PRZELEW WŁASNY", "RACHUNEK WŁASNY", "EXCHANGE", "TOPUP", "WYMIANA", "DOŁADOWANIE"];
    private static readonly string[] CashWithdrawalTypes = ["BANKOMA", "WYPŁATA GOTÓWKI", "ATM"]; // BANKOMA: BANKOMAT, W BANKOMACIE

    /// <summary>
    /// Why the row is skipped, or <see langword="null"/> when it is a candidate. An own transfer is tested before
    /// the direction, and the currency is not tested, so a transfer is never offered as anything else.
    /// </summary>
    public static StatementSkipReason? SkipReason(StatementTransaction transaction)
    {
        if (!transaction.IsBooked)
            return StatementSkipReason.NotBooked;
        if (HasType(transaction, OwnTransferTypes))
            return StatementSkipReason.OwnTransfer;
        return transaction.Amount >= 0 ? StatementSkipReason.Incoming : null;
    }

    /// <summary>The kind of a candidate, from the bank's operation type; an export without types gives none as cash.</summary>
    public static StatementRowKind Kind(StatementTransaction transaction)
        => HasType(transaction, CashWithdrawalTypes) ? StatementRowKind.Cash : StatementRowKind.Expense;

    private static bool HasType(StatementTransaction transaction, string[] types)
    {
        var type = transaction.BankType.ToUpperInvariant();
        return types.Any(t => type.Contains(t, StringComparison.Ordinal));
    }
}
