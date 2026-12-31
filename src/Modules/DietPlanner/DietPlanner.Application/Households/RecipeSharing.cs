namespace DietPlanner.Application.Households;

using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

/// <summary>A recipe that others can see must not contain private products: opening it names every ingredient.</summary>
internal static class RecipeSharing
{
    /// <summary>
    /// Rejects <paramref name="products"/> that are private when the recipe is not. The message names only the
    /// products the caller can see and counts the others.
    /// </summary>
    /// <param name="commandName">The command to report the error for.</param>
    /// <param name="library">What the caller can see.</param>
    /// <param name="recipeVisibility">Who will see the recipe.</param>
    /// <param name="products">The products to check.</param>
    /// <exception cref="CommandValidationException">At least one product is private and the recipe is not.</exception>
    public static void DemandNoPrivateProducts(
        string commandName, LibraryAccess library, Visibility recipeVisibility, IEnumerable<Product> products)
    {
        if (recipeVisibility == Visibility.Private)
            return;

        var privateProducts = products.Where(p => p.Visibility == Visibility.Private).ToList();
        if (privateProducts.Count == 0)
            return;

        var readable = privateProducts.Where(p => library.CanRead(p.CreatedByUserId, p.Visibility)).ToList();
        var listed = readable.Select(p => $"'{p.Name}'").Distinct().ToList();
        var advice = "Share the products or make the recipe private.";
        var hidden = privateProducts.Count - readable.Count;
        if (hidden > 0)
        {
            var (count, them) = hidden == 1 ? ("1 product", "it") : ($"{hidden} products", "them");
            listed.Add($"{count} of someone else");
            advice = readable.Count == 0
                ? $"Remove {them} or make the recipe private."
                : "Share what is yours and remove the rest, or make the recipe private.";
        }

        throw new CommandValidationException(commandName,
            [new ValidationError("Visibility", $"Others can see this recipe, but these products are private: {string.Join(", ", listed)}. {advice}")]);
    }
}
