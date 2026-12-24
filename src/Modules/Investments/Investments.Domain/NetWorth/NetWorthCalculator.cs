namespace Investments.Domain.NetWorth;

using Investments.Domain.Fx;
using Investments.Domain.ValueObjects;

/// <summary>
/// Net worth on a date: for each wallet, its latest balance on or before the date, converted to PLN
/// at the rate for that date (history) or at today's rate (the current figure). A foreign balance without a rate is left out and marks the result
/// incomplete — never guessed. Net contributions on or before the date are converted at the balance's rate,
/// so gain excludes currency moves (design §14).
/// </summary>
public sealed class NetWorthCalculator
{
    private readonly IReadOnlyList<NetWorthWallet> _wallets;
    private readonly Dictionary<WalletId, NetWorthBalance[]> _balances;
    private readonly ILookup<WalletId, NetWorthContribution> _contributions;
    private readonly FxRateBook _rates;

    /// <summary>Creates a calculator over a fixed set of wallets, their balances and rates.</summary>
    /// <param name="wallets">The wallets in scope.</param>
    /// <param name="balances">Their balances, any order; balances of other wallets are ignored.</param>
    /// <param name="rates">Rates covering the dates to value.</param>
    /// <param name="contributions">Their deposits and withdrawals, any order; none when omitted.</param>
    public NetWorthCalculator(
        IReadOnlyList<NetWorthWallet> wallets,
        IEnumerable<NetWorthBalance> balances,
        FxRateBook rates,
        IEnumerable<NetWorthContribution>? contributions = null)
    {
        ArgumentNullException.ThrowIfNull(wallets);
        ArgumentNullException.ThrowIfNull(balances);
        _wallets = wallets;
        _rates = rates ?? throw new ArgumentNullException(nameof(rates));
        _balances = balances
            .GroupBy(b => b.WalletId)
            .ToDictionary(g => g.Key, g => g.OrderBy(b => b.AsOf).ToArray());
        _contributions = (contributions ?? []).ToLookup(c => c.WalletId);
    }

    /// <summary>Net worth on <paramref name="date"/>, at that date's rates. A wallet archived on or before the date doesn't count.</summary>
    /// <param name="date">The reference date.</param>
    public NetWorthPoint ValueAt(DateOnly date) => ValueAt(date, date, flagOutdated: false);

    /// <summary>
    /// Net worth on <paramref name="date"/>, at the newest rates in the book (today's). A wallet with a deposit or
    /// withdrawal newer than its balance is marked outdated and has no gain.
    /// </summary>
    /// <param name="date">The reference date for balances.</param>
    public NetWorthPoint ValueAtLatestRates(DateOnly date) => ValueAt(date, DateOnly.MaxValue, flagOutdated: true);

    /// <summary>
    /// The change between two balances of one wallet with the money put in or taken out between them removed.
    /// A balance is the end of its day: flows dated after <paramref name="previous"/> up to and including
    /// <paramref name="latest"/> belong to the change.
    /// </summary>
    /// <param name="previous">The earlier balance.</param>
    /// <param name="latest">The later balance.</param>
    /// <param name="flows">The wallet's deposits and withdrawals, any order and any date.</param>
    public static decimal ChangeExcludingFlows(NetWorthBalance previous, NetWorthBalance latest, IEnumerable<NetWorthContribution> flows)
    {
        ArgumentNullException.ThrowIfNull(previous);
        ArgumentNullException.ThrowIfNull(latest);
        return latest.Amount - previous.Amount - flows.Where(f => f.Date > previous.AsOf && f.Date <= latest.AsOf).Sum(f => f.Amount);
    }

    private NetWorthPoint ValueAt(DateOnly date, DateOnly rateDate, bool flagOutdated)
    {
        List<WalletValue> values = [];
        foreach (var wallet in _wallets.Where(w => !(w.ArchivedOn <= date)))
        {
            var balance = _balances.TryGetValue(wallet.Id, out var history) ? history.LastOrDefault(b => b.AsOf <= date) : null;
            var flows = _contributions[wallet.Id].Where(c => c.Date <= date).ToList();
            decimal? invested = flows.Count == 0 ? null : flows.Sum(c => c.Amount);
            values.Add(new WalletValue(
                wallet,
                balance,
                balance is null ? null : _rates.ToPln(balance.Amount, wallet.Currency, rateDate),
                invested,
                invested is null ? null : _rates.ToPln(invested.Value, wallet.Currency, rateDate),
                flagOutdated && balance is not null && flows.Any(f => f.Date > balance.AsOf)));
        }

        return new NetWorthPoint(
            date,
            values.Sum(v => v.Pln?.Amount ?? 0m),
            values.Any(v => v.Pln?.RateMissing == true),
            values);
    }

    /// <summary>
    /// The dates of a month-end series over <c>[from, to]</c>: every last day of a month in the range,
    /// plus <paramref name="to"/> itself when it is not a month end (the current month so far).
    /// </summary>
    /// <param name="from">First date, inclusive.</param>
    /// <param name="to">Last date, inclusive.</param>
    public static IReadOnlyList<DateOnly> MonthEnds(DateOnly from, DateOnly to)
    {
        List<DateOnly> dates = [];
        for (var end = EndOfMonth(from); end <= to; end = EndOfMonth(end.AddDays(1)))
            dates.Add(end);
        if (from <= to && EndOfMonth(to) != to)
            dates.Add(to);
        return dates;
    }

    private static DateOnly EndOfMonth(DateOnly date) => new(date.Year, date.Month, DateTime.DaysInMonth(date.Year, date.Month));
}
