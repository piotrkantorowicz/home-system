namespace Investments.Application.Queries.ListBalancesOnDate;

using Shared.Abstractions.Cqrs;

/// <summary>Reads the balances that some wallets have on exactly one date. A wallet without one is left out.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="WalletIds">The wallets; not-found when one of them is missing or invisible.</param>
/// <param name="AsOf">The date.</param>
public sealed record ListBalancesOnDateQuery(string AuthSubject, IReadOnlyCollection<Guid> WalletIds, DateOnly AsOf)
    : IQuery<IReadOnlyList<BalanceOnDateDto>>;
