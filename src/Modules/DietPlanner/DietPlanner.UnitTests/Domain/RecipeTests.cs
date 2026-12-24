namespace DietPlanner.UnitTests.Domain;

using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Exceptions;
using DietPlanner.Domain.ValueObjects;

/// <summary>Unit tests for <c>Recipe</c> domain rules: in-memory only, no infrastructure and no mocks.</summary>
public sealed class RecipeTests
{
    /// <summary>With valid data: <c>Create</c> creates recipe.</summary>
    [Fact]
    public void Create_WithValidData_CreatesRecipe()
    {
        var id = RecipeId.New();

        var recipe = Recipe.Create(id, "Pasta", "Tasty pasta", null, 2, 20, "user-1", TestClock.UtcNow);

        recipe.Id.ShouldBe(id);
        recipe.Name.ShouldBe("Pasta");
        recipe.Description.ShouldBe("Tasty pasta");
        recipe.Servings.ShouldBe(2);
        recipe.PrepTimeMinutes.ShouldBe(20);
        recipe.Ingredients.ShouldBeEmpty();
        recipe.IsDeleted.ShouldBeFalse();
    }

    /// <summary>With an alias: <c>AddIngredient</c> stores the canonical unit.</summary>
    [Fact]
    public void AddIngredient_WithUnitAlias_StoresCanonicalUnit()
    {
        var recipe = Recipe.Create(RecipeId.New(), "Pasta", null, null, 2, 20, "user-1", TestClock.UtcNow);

        recipe.AddIngredient(RecipeIngredientId.New(), ProductId.New(), 1m, "sztuka");

        recipe.Ingredients.Single().Unit.ShouldBe("piece");
    }

    /// <summary>Without a visibility: <c>Create</c> shares the recipe with the household; <c>ChangeVisibility</c> changes it.</summary>
    [Fact]
    public void Create_WithoutVisibility_DefaultsToHousehold()
    {
        var recipe = Recipe.Create(RecipeId.New(), "Pasta", null, null, 2, null, "user-1", TestClock.UtcNow);

        recipe.Visibility.ShouldBe(Visibility.Household);
        recipe.ChangeVisibility(Visibility.Private);
        recipe.Visibility.ShouldBe(Visibility.Private);
    }

    /// <summary><c>AddIngredient</c> adds to collection.</summary>
    [Fact]
    public void AddIngredient_AddsToCollection()
    {
        var recipe = Recipe.Create(RecipeId.New(), "Pasta", null, null, 2, null, "user-1", TestClock.UtcNow);
        var productId = ProductId.New();

        recipe.AddIngredient(RecipeIngredientId.New(), productId, 200m, "g");

        recipe.Ingredients.ShouldHaveSingleItem();
        recipe.Ingredients.First().ProductId.ShouldBe(productId);
        recipe.Ingredients.First().Amount.ShouldBe(200m);
    }

    /// <summary><c>ClearIngredients</c> removes all.</summary>
    [Fact]
    public void ClearIngredients_RemovesAll()
    {
        var recipe = Recipe.Create(RecipeId.New(), "Pasta", null, null, 2, null, "user-1", TestClock.UtcNow);
        recipe.AddIngredient(RecipeIngredientId.New(), ProductId.New(), 100m, "g");
        recipe.AddIngredient(RecipeIngredientId.New(), ProductId.New(), 50m, "ml");

        recipe.ClearIngredients();

        recipe.Ingredients.ShouldBeEmpty();
    }

    /// <summary>With valid data: <c>Update</c> updates recipe.</summary>
    [Fact]
    public void Update_WithValidData_UpdatesRecipe()
    {
        var recipe = Recipe.Create(RecipeId.New(), "Old", null, null, 1, null, "user-1", TestClock.UtcNow);

        recipe.Update("New", "desc", "instructions", 4, 30, TestClock.UtcNow);

        recipe.Name.ShouldBe("New");
        recipe.Description.ShouldBe("desc");
        recipe.Servings.ShouldBe(4);
        recipe.PrepTimeMinutes.ShouldBe(30);
        recipe.UpdatedAt.ShouldNotBeNull();
    }

    /// <summary>When not deleted: <c>SoftDelete</c> sets deleted at.</summary>
    [Fact]
    public void SoftDelete_WhenNotDeleted_SetsDeletedAt()
    {
        var recipe = Recipe.Create(RecipeId.New(), "Pasta", null, null, 2, null, "user-1", TestClock.UtcNow);

        recipe.SoftDelete(TestClock.UtcNow);

        recipe.IsDeleted.ShouldBeTrue();
    }

    /// <summary>When already deleted: <c>SoftDelete</c> throws domain exception.</summary>
    [Fact]
    public void SoftDelete_WhenAlreadyDeleted_ThrowsDomainException()
    {
        var recipe = Recipe.Create(RecipeId.New(), "Pasta", null, null, 2, null, "user-1", TestClock.UtcNow);
        recipe.SoftDelete(TestClock.UtcNow);

        var act = () => recipe.SoftDelete(TestClock.UtcNow);

        act.ShouldThrow<DietPlannerDomainException>();
    }
}
