namespace DietPlanner.Mcp;

/// <summary>
/// One product recorded as eaten on a meal. <c>override_meal</c> takes the same product id, amount and unit back.
/// </summary>
/// <param name="ProductId">The product; valid in <c>override_meal</c> for this meal even when the caller cannot see it, unless it was deleted.</param>
/// <param name="ProductName">Product name; "Private product" for another person's private one.</param>
/// <param name="Amount">Quantity eaten.</param>
/// <param name="Unit">Unit of the amount.</param>
public sealed record EatenProductDto(Guid ProductId, string ProductName, decimal Amount, string Unit);
