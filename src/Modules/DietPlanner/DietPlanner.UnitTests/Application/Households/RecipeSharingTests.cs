namespace DietPlanner.UnitTests.Application.Households;

#pragma warning disable IDE0005 // REASON: InternalsVisibleTo prevents Roslyn from resolving internal test types.
using DietPlanner.Application.Households;
#pragma warning restore IDE0005
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

/// <summary>Unit tests for <c>RecipeSharing</c>: what the refusal says about own products and those of others.</summary>
public sealed class RecipeSharingTests
{
    private const string Me = "sub-me";
    private const string Housemate = "sub-alex";

    private static readonly LibraryAccess Library = new(Me, "Adult", [Me, Housemate]);

    /// <summary>The refusal names own products, counts the others, and advises only what the caller can do.</summary>
    [Theory]
    [InlineData(1, 0, "'own-1'. Share the products or make the recipe private.")]
    [InlineData(0, 1, "1 product of someone else. Remove it or make the recipe private.")]
    [InlineData(0, 2, "2 products of someone else. Remove them or make the recipe private.")]
    [InlineData(1, 1, "'own-1', 1 product of someone else. Share what is yours and remove the rest, or make the recipe private.")]
    public void DemandNoPrivateProducts_SharedRecipe_SaysWhatTheCallerCanDo(int own, int others, string expected)
    {
        Product[] products = [.. ProductsOf(Me, "own", own), .. ProductsOf(Housemate, "secret", others)];

        var refusal = Should.Throw<CommandValidationException>(
            () => RecipeSharing.DemandNoPrivateProducts("Command", Library, Visibility.Household, products));

        refusal.Errors.ShouldHaveSingleItem().ErrorMessage
            .ShouldBe($"Others can see this recipe, but these products are private: {expected}");
    }

    private static IEnumerable<Product> ProductsOf(string creator, string name, int count)
        => Enumerable.Range(1, count).Select(i => Product.Create(
            ProductId.New(), $"{name}-{i}", new NutritionPer100g(null, null, null, null, null), "g", null, null,
            creator, TestClock.UtcNow, visibility: Visibility.Private));
}
