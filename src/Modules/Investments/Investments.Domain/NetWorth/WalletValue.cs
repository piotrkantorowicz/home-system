namespace Investments.Domain.NetWorth;

using Investments.Domain.Fx;

/// <summary>A wallet's contribution on a date.</summary>
/// <param name="Wallet">The wallet.</param>
/// <param name="Balance">Its latest balance on or before the date; <see langword="null"/> when none (contributes nothing).</param>
/// <param name="Pln">That balance in PLN at the date's rate; <see langword="null"/> without a balance.</param>
/// <param name="Invested">Net deposits on or before the date, in the wallet's currency; <see langword="null"/> when none recorded.</param>
/// <param name="InvestedPln"><paramref name="Invested"/> in PLN at the same rate as the balance; <see langword="null"/> without it.</param>
/// <param name="BalanceOutdated">Money moved after <paramref name="Balance"/>, so balance − invested would be a false gain or loss.</param>
public sealed record WalletValue(NetWorthWallet Wallet, NetWorthBalance? Balance, PlnValue? Pln, decimal? Invested = null, PlnValue? InvestedPln = null, bool BalanceOutdated = false)
{
    /// <summary>Balance − invested in PLN; <see langword="null"/> unless both have a PLN amount and the balance is not outdated.</summary>
    public decimal? GainPln => BalanceOutdated ? null : Pln?.Amount - InvestedPln?.Amount;
}
