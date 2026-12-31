namespace DietPlanner.Application.Shopping;

using DietPlanner.Domain.Services;

/// <summary>What the meals of a date range need of one product, in the unit of its shopping-list row.</summary>
/// <param name="ProductName">Display name of the product; "Private product" when <paramref name="Hidden"/>.</param>
/// <param name="ToEat">Unrounded amount for the meals still to be eaten.</param>
/// <param name="Eaten">Unrounded amount planned for the meals already eaten, as planned or replaced.</param>
/// <param name="Hidden">Whether the caller may not see the name of the product.</param>
internal sealed record ShoppingNeed(string ProductName, decimal ToEat, decimal Eaten, bool Hidden = false)
{
    /// <summary>Decimals of an amount on the list and in a tick.</summary>
    private const int Decimals = 2;

    /// <summary>The planned, the eaten and the ticked amount are rounded apart, so their sums may differ by this much.</summary>
    private const decimal RoundingSlack = 0.01m;

    /// <summary>The amount on the list.</summary>
    public decimal Total => StoredAmount.Round(ToEat, Decimals);

    /// <summary>The amount already eaten as the list reports it, or <see langword="null"/> when nothing was.</summary>
    public decimal? EatenTotal => Eaten > 0 ? StoredAmount.Round(Eaten, Decimals) : null;

    /// <summary>
    /// The amount to store for a tick. It counts the meals already eaten too, so that it stays comparable when more are eaten
    /// or reset later. A tick may arrive long after it was made, so it brings along what was eaten by then. Without that,
    /// meals eaten in the meantime are only recognised when the ticked amount is more than is still needed.
    /// </summary>
    /// <param name="ticked">The amount the row showed when it was ticked.</param>
    /// <param name="eatenByThen"><see cref="EatenTotal"/> when it was ticked, or <see langword="null"/> when the sender does not know.</param>
    public decimal CoveredBy(decimal ticked, decimal? eatenByThen = null)
        => StoredAmount.Round(
            eatenByThen is { } eaten ? ticked + eaten : Math.Max(ticked, Math.Min(ticked, Total) + Eaten), Decimals);

    /// <summary>What is left of a tick for the meals still to be eaten, or <see langword="null"/> when they used it up.</summary>
    /// <param name="covered">The stored amount, from <see cref="CoveredBy"/>.</param>
    public decimal? LeftOf(decimal covered)
    {
        decimal left = Math.Round(covered - Eaten, Decimals, MidpointRounding.AwayFromZero);
        return left > 0 ? left : null;
    }

    /// <summary>Whether what is left of a tick is enough for the meals still to be eaten.</summary>
    /// <param name="covered">The stored amount, from <see cref="CoveredBy"/>.</param>
    public bool IsCoveredBy(decimal covered) => LeftOf(covered) is { } left && Total <= left + RoundingSlack;
}
