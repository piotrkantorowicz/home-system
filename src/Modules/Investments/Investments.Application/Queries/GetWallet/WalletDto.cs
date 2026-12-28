namespace Investments.Application.Queries.GetWallet;

using Investments.Application.Common;

/// <summary>A wallet as seen by an authorised caller.</summary>
/// <param name="Id">Wallet identifier.</param>
/// <param name="Name">Display name.</param>
/// <param name="Institution">Where it is held, e.g. <c>XTB</c>.</param>
/// <param name="Kind">Account kind, e.g. <c>IKE</c>.</param>
/// <param name="Currency"><c>PLN</c>, <c>EUR</c> or <c>USD</c>.</param>
/// <param name="Visibility"><c>Shared</c> or <c>Private</c>.</param>
/// <param name="OwnerPersonId">The legal owner.</param>
/// <param name="OwnerName">The owner's current name, or the stored snapshot once they left the roster.</param>
/// <param name="IsArchived">Hidden from active lists and totals.</param>
/// <param name="Version">Concurrency token; send it back on edit.</param>
/// <param name="CreatedAt">Creation time, UTC.</param>
/// <param name="CanChangeVisibility">Whether the caller may change visibility (owner or managing adult); false for a child's private wallet, which they may not share.</param>
/// <param name="LatestBalance">Latest recorded balance in the wallet's currency, e.g. <c>"12450.10"</c>; <see langword="null"/> before the first.</param>
/// <param name="LatestAsOf">Date of <paramref name="LatestBalance"/>.</param>
/// <param name="LatestBalancePln">The latest balance in PLN at the NBP rate for its date; <see langword="null"/> before the first balance or when the rate is missing.</param>
/// <param name="Rate">The NBP rate used; <see langword="null"/> for PLN wallets.</param>
/// <param name="RateMissing">A foreign wallet whose latest balance has no NBP rate on or before its date yet.</param>
/// <param name="PreviousBalance">The balance recorded before <paramref name="LatestBalance"/>, in the wallet's currency; <see langword="null"/> with fewer than two.</param>
/// <param name="ChangeSincePrevious">Latest − previous balance without the deposits and withdrawals between them; <see langword="null"/> with fewer than two balances.</param>
/// <param name="CanDelete">The caller is the owner or a managing adult, and the wallet has no balance, deposit or withdrawal.</param>
public sealed record WalletDto(
    Guid Id,
    string Name,
    string Institution,
    string Kind,
    string Currency,
    string Visibility,
    Guid OwnerPersonId,
    string OwnerName,
    bool IsArchived,
    uint Version,
    DateTimeOffset CreatedAt,
    bool CanChangeVisibility,
    string? LatestBalance,
    DateOnly? LatestAsOf,
    string? LatestBalancePln,
    FxRateDto? Rate,
    bool RateMissing,
    string? PreviousBalance,
    string? ChangeSincePrevious,
    bool CanDelete);
