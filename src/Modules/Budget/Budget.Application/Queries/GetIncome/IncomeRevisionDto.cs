namespace Budget.Application.Queries.GetIncome;

/// <summary>One entry of an income's history, with the full state it produced.</summary>
/// <param name="RevisionNumber">1 for creation, then increasing.</param>
/// <param name="Operation"><c>Create</c>, <c>Update</c> or <c>Void</c>.</param>
/// <param name="ActorPersonId">Who made the change.</param>
/// <param name="ActorDisplayName">Their name at the time.</param>
/// <param name="Reason">Why; <see langword="null"/> for creation.</param>
/// <param name="CreatedAt">When, UTC.</param>
/// <param name="Amount">Amount in this state.</param>
/// <param name="ReceivedOn">Date in this state.</param>
/// <param name="Source">Source in this state.</param>
/// <param name="Note">Note in this state.</param>
/// <param name="IsVoided">Whether it was void in this state.</param>
public sealed record IncomeRevisionDto(
    int RevisionNumber,
    string Operation,
    Guid ActorPersonId,
    string ActorDisplayName,
    string? Reason,
    DateTime CreatedAt,
    string Amount,
    DateOnly ReceivedOn,
    string Source,
    string? Note,
    bool IsVoided);
