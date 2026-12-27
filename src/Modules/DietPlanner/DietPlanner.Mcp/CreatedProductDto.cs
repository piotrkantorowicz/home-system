namespace DietPlanner.Mcp;

/// <summary>
/// The product a <c>create_product</c> call created, or created on an earlier call with the same operation key.
/// </summary>
/// <param name="ProductId">Id of the product, for recipe ingredients.</param>
/// <param name="Name">Its name.</param>
/// <param name="Visibility">Who besides the caller can see it: <c>Private</c>, <c>Household</c> or <c>Public</c>.</param>
public sealed record CreatedProductDto(Guid ProductId, string Name, string Visibility);
