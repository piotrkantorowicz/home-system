namespace Budget.Domain.Exceptions;

/// <summary>
/// The <c>code</c> a Budget problem response carries. The UI maps each one to a translated text, so a value is
/// part of the API contract.
/// </summary>
public static class BudgetErrorCodes
{
    /// <summary>A statement file has more data rows than one import takes; sent with <c>rowCount</c> and <c>maxRows</c>.</summary>
    public const string StatementTooManyRows = "budget.statement_too_many_rows";
}
