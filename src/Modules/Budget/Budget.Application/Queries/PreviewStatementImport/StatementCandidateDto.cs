namespace Budget.Application.Queries.PreviewStatementImport;

using Budget.Application.Queries.GetExpense;

/// <summary>A statement row that can become an expense (<c>bank-import.md</c> §4.3).</summary>
/// <param name="LineNumber">1-based line in the file.</param>
/// <param name="SourceKey">64 lowercase hex characters; send back on import.</param>
/// <param name="OccurredOn">Purchase date.</param>
/// <param name="Amount">Positive decimal string, fees included.</param>
/// <param name="Description">Proposed description, at most 80 characters.</param>
/// <param name="MerchantKey">Merchant the category is learned for; send back on import. <see langword="null"/> when the row names none.</param>
/// <param name="SuggestedCategory">Category last imported for this merchant in the envelope's scope; <see langword="null"/> when none.</param>
/// <param name="Status"><c>New</c>, <c>AlreadyImported</c> (not selectable), <c>VoidedEarlier</c> (imported and then voided; select only on request) or <c>PossibleDuplicate</c>.</param>
/// <param name="Matches">For <c>PossibleDuplicate</c>: up to five visible expenses with the same amount within two days.</param>
public sealed record StatementCandidateDto(
    int LineNumber,
    string SourceKey,
    DateOnly OccurredOn,
    string Amount,
    string Description,
    string? MerchantKey,
    string? SuggestedCategory,
    string Status,
    IReadOnlyList<ExpenseDto> Matches);
