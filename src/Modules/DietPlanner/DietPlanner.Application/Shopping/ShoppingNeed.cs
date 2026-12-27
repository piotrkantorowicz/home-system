namespace DietPlanner.Application.Shopping;

using DietPlanner.Domain.Services;

/// <summary>What the meals of a date range need of one product, in the unit of its shopping-list row.</summary>
/// <param name="ProductName">Display name of the product.</param>
/// <param name="ToEat">Unrounded amount for the meals still to be eaten.</param>
/// <param name="Eaten">Unrounded amount planned for the meals already eaten, as planned or replaced.</param>
internal sealed record ShoppingNeed(string ProductName, decimal ToEat, decimal Eaten)
{
    /// <summary>Decimals of an amount on the list and in a tick.</summary>
    private const int Decimals = 2;

    /// <summary>The planned, the eaten and the ticked amount are rounded apart, so their sums may differ by this much.</summary>
    private const decimal RoundingSlack = 0.01m;

    /// <summary>The amount on the list.</summary>
    public decimal Total => StoredAmount.Round(ToEat, Decimals);

    /// <summary>
    /// The amount to store for a tick. It counts the meals already eaten too, so that it stays comparable when more are eaten
    /// or reset later. A tick may arrive late, after some of its meals were eaten; these are not counted twice.
    /// </summary>
    /// <param name="ticked">The amount the row showed when it was ticked.</param>
    public decimal CoveredBy(decimal ticked)
        => Math.Round(Math.Max(ticked, Math.Min(ticked, Total) + Eaten), Decimals);

    /// <summary>What is left of a tick for the meals still to be eaten, or <see langword="null"/> when they used it up.</summary>
    /// <param name="covered">The stored amount, from <see cref="CoveredBy"/>.</param>
    public decimal? LeftOf(decimal covered)
    {
        decimal left = Math.Round(covered - Eaten, Decimals);
        return left > 0 ? left : null;
    }

    /// <summary>Whether what is left of a tick is enough for the meals still to be eaten.</summary>
    /// <param name="covered">The stored amount, from <see cref="CoveredBy"/>.</param>
    public bool IsCoveredBy(decimal covered) => LeftOf(covered) is { } left && Total <= left + RoundingSlack;
}
