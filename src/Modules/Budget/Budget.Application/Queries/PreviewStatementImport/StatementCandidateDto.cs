namespace Budget.Application.Queries.PreviewStatementImport;

using Budget.Application.Queries.GetExpense;

/// <summary>A statement row that can become an expense (<c>bank-import.md</c> §4.3).</summary>
/// <param name="LineNumber">1-based line in the file.</param>
/// <param name="SourceKey">64 lowercase hex characters; send back on import.</param>
/// <param name="OccurredOn">Purchase date.</param>
/// <param name="Amount">Positive decimal string, fees included; <see langword="null"/> for a row in another currency, whose amount the user must enter.</param>
/// <param name="Description">Proposed description, at most 80 characters.</param>
/// <param name="MerchantKey">Merchant the category is learned for; send back on import. <see langword="null"/> when the row names none.</param>
/// <param name="Merchant">The same merchant as shown, at most 80 characters; send back on import to keep it on the expense.</param>
/// <param name="SuggestedCategory">Category last imported for this merchant in the envelope's scope; <see langword="null"/> when none.</param>
/// <param name="Status"><c>New</c>, <c>AlreadyImported</c> (not selectable), <c>VoidedEarlier</c> (imported and then voided; select only on request) or <c>PossibleDuplicate</c>.</param>
/// <param name="Kind"><c>Expense</c>, or <c>Cash</c> for a cash withdrawal; select cash only on request.</param>
/// <param name="OriginalAmount">For a row in another currency: what the bank charged, a positive decimal string. Select such a row only on request.</param>
/// <param name="OriginalCurrency">The ISO code of <paramref name="OriginalAmount"/>; <see langword="null"/> in the budget's currency.</param>
/// <param name="Matches">For <c>PossibleDuplicate</c>: up to five visible expenses with the same amount within two days. Not checked for a row in another currency.</param>
public sealed record StatementCandidateDto(
    int LineNumber,
    string SourceKey,
    DateOnly OccurredOn,
    string? Amount,
    string Description,
    string? MerchantKey,
    string? Merchant,
    string? SuggestedCategory,
    string Status,
    string Kind,
    string? OriginalAmount,
    string? OriginalCurrency,
    IReadOnlyList<ExpenseDto> Matches);
