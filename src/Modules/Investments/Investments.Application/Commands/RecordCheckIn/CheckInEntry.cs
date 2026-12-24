namespace Investments.Application.Commands.RecordCheckIn;

/// <summary>One wallet's balance in a check-in.</summary>
/// <param name="WalletId">A wallet the caller may see.</param>
/// <param name="Amount">Decimal string, ≥ 0, at most two decimals.</param>
/// <param name="Note">Note, at most 200 characters; omit it to keep the saved one, send an empty string to clear it.</param>
public sealed record CheckInEntry(Guid WalletId, string Amount, string? Note);
