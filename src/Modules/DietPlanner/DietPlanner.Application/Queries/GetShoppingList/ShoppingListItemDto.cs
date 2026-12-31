namespace DietPlanner.Application.Queries.GetShoppingList;

/// <summary>
/// Total amount of one product needed for the planned meals in a range; meals already eaten are left out. One line per product, or more when its units cannot be converted, sorted by product name.
/// </summary>
/// <param name="ProductId">The product.</param>
/// <param name="ProductName">Display name of the product; "Private product" when <paramref name="Hidden"/>.</param>
/// <param name="TotalAmount">Summed quantity in <paramref name="Unit"/> across all meals still to be eaten.</param>
/// <param name="Unit"><c>g</c>, <c>ml</c> or <c>piece</c>, by the product's default unit; a unit the app does not know stays as it was entered.</param>
/// <param name="IsChecked">Whether a household member marked this row (product and unit, for this exact date range) as bought and no more is needed than was bought.</param>
/// <param name="CheckedAmount">What is left of the amount bought at the last tick after the meals eaten since, or <see langword="null"/> when nothing is left, not ticked or unknown. Below <paramref name="TotalAmount"/>, the difference is still to buy.</param>
/// <param name="EatenAmount">Quantity of the meals in the range that were already eaten, or <see langword="null"/> when none were. Send it back when ticking.</param>
/// <param name="Hidden">A private product of somebody outside the caller's household, so the caller gets no name.</param>
public sealed record ShoppingListItemDto(
    Guid ProductId,
    string ProductName,
    decimal TotalAmount,
    string Unit,
    bool IsChecked = false,
    decimal? CheckedAmount = null,
    decimal? EatenAmount = null,
    bool Hidden = false);
