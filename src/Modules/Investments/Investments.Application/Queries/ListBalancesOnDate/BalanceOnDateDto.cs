namespace Investments.Application.Queries.ListBalancesOnDate;

/// <summary>A wallet's balance on one date.</summary>
/// <param name="WalletId">The wallet.</param>
/// <param name="WalletName">Its display name.</param>
/// <param name="Currency"><c>PLN</c>, <c>EUR</c> or <c>USD</c>.</param>
/// <param name="Amount">Decimal string in that currency, e.g. <c>"12450.10"</c>.</param>
/// <param name="Note">Optional note.</param>
public sealed record BalanceOnDateDto(Guid WalletId, string WalletName, string Currency, string Amount, string? Note);
