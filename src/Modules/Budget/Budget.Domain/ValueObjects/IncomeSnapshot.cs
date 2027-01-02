namespace Budget.Domain.ValueObjects;

/// <summary>The full state an income revision produced. Who can see it and who recorded it never change, so they are not repeated here.</summary>
/// <param name="Amount">Amount, two decimals.</param>
/// <param name="ReceivedOn">Date the money came in.</param>
/// <param name="Source">Where it came from.</param>
/// <param name="Note">Note; <see langword="null"/> when none.</param>
/// <param name="IsVoided">Whether it was void in this state.</param>
public sealed record IncomeSnapshot(decimal Amount, DateOnly ReceivedOn, string Source, string? Note, bool IsVoided);
