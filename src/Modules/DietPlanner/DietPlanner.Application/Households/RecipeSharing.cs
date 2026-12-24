namespace DietPlanner.Application.Households;

using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

/// <summary>A recipe that others can see must not contain private products: opening it names every ingredient.</summary>
internal static class RecipeSharing
{
    /// <summary>Rejects <paramref name="products"/> that are private when the recipe is not.</summary>
    /// <param name="commandName">The command to report the error for.</param>
    /// <param name="recipeVisibility">Who will see the recipe.</param>
    /// <param name="products">The products to check.</param>
    /// <exception cref="CommandValidationException">At least one product is private and the recipe is not.</exception>
    public static void DemandNoPrivateProducts(string commandName, Visibility recipeVisibility, IEnumerable<Product> products)
    {
        if (recipeVisibility == Visibility.Private)
            return;

        var names = products.Where(p => p.Visibility == Visibility.Private).Select(p => $"'{p.Name}'").Distinct().ToList();
        if (names.Count > 0)
            throw new CommandValidationException(commandName,
                [new ValidationError("Visibility", $"Others can see this recipe, but these products are private: {string.Join(", ", names)}. Share the products or make the recipe private.")]);
    }
}
