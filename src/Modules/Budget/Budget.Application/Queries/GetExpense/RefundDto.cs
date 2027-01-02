namespace Budget.Application.Queries.GetExpense;

/// <summary>Money that came back for an expense.</summary>
/// <param name="Id">Identifier.</param>
/// <param name="Amount">Amount, two decimals.</param>
/// <param name="ReceivedOn">When it came back; it counts in that month.</param>
/// <param name="Note">Optional note.</param>
/// <param name="Shares">How much of each person's share it gives back; empty when the expense is not shared.</param>
/// <param name="Lines">How it is divided among the categories.</param>
/// <param name="AddedByPersonId">Who recorded it.</param>
/// <param name="AddedByDisplayName">Name of who recorded it.</param>
/// <param name="CreatedAt">When it was recorded, UTC.</param>
/// <param name="Revision">Send it back to void the refund.</param>
/// <param name="IsVoided">A voided refund counts nowhere.</param>
/// <param name="VoidReason">Why it was voided.</param>
/// <param name="VoidedByDisplayName">Name of who voided it.</param>
/// <param name="VoidedAt">When it was voided, UTC.</param>
public sealed record RefundDto(
    Guid Id,
    string Amount,
    DateOnly ReceivedOn,
    string? Note,
    IReadOnlyList<ExpenseShareDto> Shares,
    IReadOnlyList<ExpenseLineDto> Lines,
    Guid AddedByPersonId,
    string AddedByDisplayName,
    DateTime CreatedAt,
    int Revision,
    bool IsVoided,
    string? VoidReason,
    string? VoidedByDisplayName,
    DateTime? VoidedAt);
