namespace Budget.Domain.Exceptions;

/// <summary>
/// The <c>code</c> a Budget problem response carries. The UI maps each one to a translated text, so a value is
/// part of the API contract.
/// </summary>
public static class BudgetErrorCodes
{
    /// <summary>A statement file has more data rows than one import takes; sent with <c>rowCount</c> and <c>maxRows</c>.</summary>
    public const string StatementTooManyRows = "budget.statement_too_many_rows";

    /// <summary>Another active category of the budget already shows this name.</summary>
    public const string DuplicateCategoryName = "budget.duplicate_category_name";

    /// <summary>The budget has as many categories of its own as it can; sent with <c>maxCategories</c>.</summary>
    public const string TooManyCategories = "budget.too_many_categories";

    /// <summary>The chosen category is archived, so a new expense cannot use it.</summary>
    public const string CategoryArchived = "budget.category_archived";

    /// <summary>The category lines of an expense do not add up to its amount.</summary>
    public const string LinesDoNotAddUp = "budget.lines_do_not_add_up";

    /// <summary>A correction names one category for an expense that is split; it has to send the lines.</summary>
    public const string ExpenseIsSplit = "budget.expense_is_split";

    /// <summary>The expense has refunds, so only its note and merchant can change.</summary>
    public const string ExpenseHasRefunds = "budget.expense_has_refunds";

    /// <summary>A refund is higher than what is left of the expense or of one category.</summary>
    public const string RefundTooHigh = "budget.refund_too_high";
}
