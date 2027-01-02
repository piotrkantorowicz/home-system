namespace Budget.Domain.ValueObjects;

/// <summary>
/// The normalised user inputs of one create/edit/void submission, stored with its revision so a
/// retry is recognised without a receipt table. Excludes server-calculated names, timestamps and
/// shares. Compared with <see cref="Matches"/>.
/// </summary>
/// <param name="Action">What the submission does, e.g. <c>Create</c>.</param>
/// <param name="AccountId">The envelope.</param>
/// <param name="Amount">Normalised money string, e.g. <c>12.30</c>.</param>
/// <param name="Category">The category's number, kept for versions that know only the built-in ones. Read <see cref="ResolveCategory"/> instead.</param>
/// <param name="OccurredOn">Purchase date.</param>
/// <param name="FundingSource">Funding source.</param>
/// <param name="PaidByPersonId">Resolved payer, or <see langword="null"/>.</param>
/// <param name="ParticipantIds">Participants in ascending ID order.</param>
/// <param name="ExpenseId">Target expense of an update or void; <see langword="null"/> for a create.</param>
/// <param name="ExpectedRevision">Revision the caller based an update or void on.</param>
/// <param name="Reason">Trimmed reason of an update or void.</param>
/// <param name="Description">Normalised description of a create or update; <see langword="null"/> when none.</param>
/// <param name="CategoryCode">Category code; <see langword="null"/> in a request stored before budgets had their own categories.</param>
/// <param name="Merchant">Normalised merchant; <see langword="null"/> when the request did not name one, empty when a correction clears it.</param>
/// <param name="RecurringExpenseId">The recurring expense whose entry a create confirms.</param>
/// <param name="DueOn">The scheduled date of that entry.</param>
public sealed record ExpenseRequest(
    string Action,
    Guid AccountId,
    string Amount,
    ExpenseCategory Category,
    DateOnly OccurredOn,
    FundingSource FundingSource,
    Guid? PaidByPersonId,
    IReadOnlyList<Guid> ParticipantIds,
    Guid? ExpenseId = null,
    int? ExpectedRevision = null,
    string? Reason = null,
    string? Description = null,
    string? CategoryCode = null,
    string? Merchant = null,
    Guid? RecurringExpenseId = null,
    DateOnly? DueOn = null)
{
    /// <summary>
    /// The category lines of a split; <see langword="null"/> for one category. Outside the constructor, because EF
    /// cannot bind a collection there.
    /// </summary>
    public List<CategoryLineSnapshot>? Lines { get; init; }

    /// <summary>The category: the code when stored, otherwise the built-in category with the stored number.</summary>
    public ExpenseCategoryCode ResolveCategory()
        => CategoryCode is null ? ExpenseCategoryCode.From(Category) : ExpenseCategoryCode.From(CategoryCode);

    /// <summary>Whether <paramref name="other"/> is the same logical request.</summary>
    /// <param name="other">A stored or incoming request.</param>
    public bool Matches(ExpenseRequest other)
        => Action == other.Action && AccountId == other.AccountId && Amount == other.Amount
           && ResolveCategory() == other.ResolveCategory() && OccurredOn == other.OccurredOn
           && FundingSource == other.FundingSource && PaidByPersonId == other.PaidByPersonId
           && ParticipantIds.SequenceEqual(other.ParticipantIds)
           && ExpenseId == other.ExpenseId && ExpectedRevision == other.ExpectedRevision && Reason == other.Reason
           && Description == other.Description && Merchant == other.Merchant && SortedLines().SequenceEqual(other.SortedLines())
           && RecurringExpenseId == other.RecurringExpenseId && DueOn == other.DueOn;

    private IEnumerable<CategoryLineSnapshot> SortedLines() => (Lines ?? []).OrderBy(l => l.CategoryCode, StringComparer.Ordinal);

    /// <summary>The request identity of voiding <paramref name="expenseId"/>; financial fields are neutral because a void carries none.</summary>
    /// <param name="accountId">The expense's envelope.</param>
    /// <param name="expenseId">The target expense.</param>
    /// <param name="expectedRevision">The revision the caller saw.</param>
    /// <param name="reason">Trimmed reason.</param>
    public static ExpenseRequest ForVoid(Guid accountId, Guid expenseId, int expectedRevision, string reason)
        => new("Void", accountId, "0.00", ExpenseCategory.Other, default, FundingSource.Individual, null, [], expenseId, expectedRevision, reason,
            CategoryCode: nameof(ExpenseCategory.Other));
}
