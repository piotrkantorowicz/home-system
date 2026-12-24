namespace DietPlanner.Application.Queries.GetShoppingList;

/// <summary>
/// Total amount of one product needed for the planned meals in a range; one line per product and unit, sorted by product name.
/// </summary>
/// <param name="ProductId">The product.</param>
/// <param name="ProductName">Display name of the product.</param>
/// <param name="TotalAmount">Summed quantity in <paramref name="Unit"/> across all planned meals.</param>
/// <param name="Unit">Unit the ingredients were specified in.</param>
/// <param name="IsChecked">Whether a household member marked this row (product and unit, for this exact date range) as bought and no more is needed than was bought.</param>
/// <param name="CheckedAmount">The amount bought at the last tick, or <see langword="null"/> when not ticked or unknown. Below <paramref name="TotalAmount"/>, the difference is still to buy.</param>
public sealed record ShoppingListItemDto(
    Guid ProductId,
    string ProductName,
    decimal TotalAmount,
    string Unit,
    bool IsChecked = false,
    decimal? CheckedAmount = null);
