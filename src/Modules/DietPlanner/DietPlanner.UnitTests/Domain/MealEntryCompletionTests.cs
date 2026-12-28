namespace DietPlanner.UnitTests.Domain;

using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Exceptions;
using DietPlanner.Domain.ValueObjects;

/// <summary>Unit tests for <c>MealEntryCompletion</c> domain rules: in-memory only, no infrastructure and no mocks.</summary>
public sealed class MealEntryCompletionTests
{
    private static MealEntry NewEntry()
        => MealEntry.Create(
            MealEntryId.New(), Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"), new DateOnly(2026, 1, 15),
            MealSlotId.New(), RecipeId.New(), 1m, null, null, null, TestClock.UtcNow);

    /// <summary><c>Create</c> defaults status to planned.</summary>
    [Fact]
    public void Create_DefaultsStatusToPlanned()
    {
        var entry = NewEntry();

        entry.Status.ShouldBe(MealEntryStatus.Planned);
        entry.ActualRecipeId.ShouldBeNull();
        entry.ActualProducts.ShouldBeEmpty();
    }

    /// <summary>From planned: <c>MarkDone</c> sets status to done.</summary>
    [Fact]
    public void MarkDone_FromPlanned_SetsStatusToDone()
    {
        var entry = NewEntry();

        entry.MarkDone();

        entry.Status.ShouldBe(MealEntryStatus.Done);
    }

    /// <summary>Already done: <c>MarkDone</c> is idempotent.</summary>
    [Fact]
    public void MarkDone_AlreadyDone_IsIdempotent()
    {
        var entry = NewEntry();
        entry.MarkDone();

        entry.MarkDone();

        entry.Status.ShouldBe(MealEntryStatus.Done);
    }

    /// <summary>When modified: <c>MarkDone</c> throws domain exception.</summary>
    [Fact]
    public void MarkDone_WhenModified_ThrowsDomainException()
    {
        var entry = NewEntry();
        entry.ApplyOverride(RecipeId.New(), []);

        var act = () => entry.MarkDone();

        act.ShouldThrow<DietPlannerDomainException>();
    }

    /// <summary>With recipe only: <c>ApplyOverride</c> sets actual recipe and status.</summary>
    [Fact]
    public void ApplyOverride_WithRecipeOnly_SetsActualRecipeAndStatus()
    {
        var entry = NewEntry();
        var actualRecipe = RecipeId.New();

        entry.ApplyOverride(actualRecipe, []);

        entry.Status.ShouldBe(MealEntryStatus.Modified);
        entry.ActualRecipeId.ShouldBe(actualRecipe);
        entry.ActualProducts.ShouldBeEmpty();
    }

    /// <summary>With products only: <c>ApplyOverride</c> sets actual products and status.</summary>
    [Fact]
    public void ApplyOverride_WithProductsOnly_SetsActualProductsAndStatus()
    {
        var entry = NewEntry();
        var productId = ProductId.New();

        entry.ApplyOverride(null, [(productId, 100m, "g")]);

        entry.Status.ShouldBe(MealEntryStatus.Modified);
        entry.ActualRecipeId.ShouldBeNull();
        entry.ActualProducts.Count.ShouldBe(1);
        entry.ActualProducts.Single().ProductId.ShouldBe(productId);
        entry.ActualProducts.Single().Amount.ShouldBe(100m);
        entry.ActualProducts.Single().Unit.ShouldBe("g");
    }

    /// <summary>With both recipe and products: <c>ApplyOverride</c> sets both.</summary>
    [Fact]
    public void ApplyOverride_WithBothRecipeAndProducts_SetsBoth()
    {
        var entry = NewEntry();
        var actualRecipe = RecipeId.New();
        var productId = ProductId.New();

        entry.ApplyOverride(actualRecipe, [(productId, 50m, "g")]);

        entry.Status.ShouldBe(MealEntryStatus.Modified);
        entry.ActualRecipeId.ShouldBe(actualRecipe);
        entry.ActualProducts.Count.ShouldBe(1);
    }

    /// <summary>With empty recipe and products: <c>ApplyOverride</c> throws domain exception.</summary>
    [Fact]
    public void ApplyOverride_WithEmptyRecipeAndProducts_ThrowsDomainException()
    {
        var entry = NewEntry();

        var act = () => entry.ApplyOverride(null, []);

        act.ShouldThrow<DietPlannerDomainException>();
    }

    /// <summary><c>ApplyOverride</c> twice replaces previous override.</summary>
    [Fact]
    public void ApplyOverride_TwiceReplacesPreviousOverride()
    {
        var entry = NewEntry();
        entry.ApplyOverride(RecipeId.New(), [(ProductId.New(), 100m, "g")]);

        var newRecipe = RecipeId.New();
        entry.ApplyOverride(newRecipe, []);

        entry.ActualRecipeId.ShouldBe(newRecipe);
        entry.ActualProducts.ShouldBeEmpty();
    }

    /// <summary>On done entry: <c>ApplyOverride</c> transitions to modified.</summary>
    [Fact]
    public void ApplyOverride_OnDoneEntry_TransitionsToModified()
    {
        var entry = NewEntry();
        entry.MarkDone();

        entry.ApplyOverride(RecipeId.New(), []);

        entry.Status.ShouldBe(MealEntryStatus.Modified);
    }

    /// <summary><c>Reset</c> clears override and status.</summary>
    [Fact]
    public void Reset_ClearsOverrideAndStatus()
    {
        var entry = NewEntry();
        entry.ApplyOverride(RecipeId.New(), [(ProductId.New(), 100m, "g")]);

        entry.Reset();

        entry.Status.ShouldBe(MealEntryStatus.Planned);
        entry.ActualRecipeId.ShouldBeNull();
        entry.ActualProducts.ShouldBeEmpty();
    }

    /// <summary>On planned entry: <c>Reset</c> is idempotent.</summary>
    [Fact]
    public void Reset_OnPlannedEntry_IsIdempotent()
    {
        var entry = NewEntry();

        entry.Reset();

        entry.Status.ShouldBe(MealEntryStatus.Planned);
    }

    /// <summary>A planned meal cannot keep figures: it follows the current products.</summary>
    [Fact]
    public void KeepEatenNutrition_WhenPlanned_ThrowsDomainException()
    {
        var act = () => NewEntry().KeepEatenNutrition(NutritionInfo.Zero, NutritionInfo.Zero);

        act.ShouldThrow<DietPlannerDomainException>();
    }

    /// <summary>A new override replaces what was eaten, so the old figures go.</summary>
    [Fact]
    public void ApplyOverride_OnDoneEntry_DropsKeptFigures()
    {
        var entry = NewEntry();
        entry.MarkDone();
        entry.KeepEatenNutrition(new NutritionInfo(100, 1, 2, 3, 4), NutritionInfo.Zero);

        entry.ApplyOverride(RecipeId.New(), []);

        entry.EatenNutrition.ShouldBeNull();
    }

    /// <summary>Moving an eaten meal to another day or editing its note keeps its figures.</summary>
    [Fact]
    public void Update_WithSameRecipeAndServings_KeepsFigures()
    {
        var entry = NewEntry();
        entry.MarkDone();
        entry.KeepEatenNutrition(new NutritionInfo(100, 1, 2, 3, 4), NutritionInfo.Zero);

        entry.Update(entry.Date.AddDays(1), MealSlotId.New(), entry.RecipeId.ShouldNotBeNull(), entry.Servings, "note", null, null);

        entry.EatenNutrition.ShouldBe(new NutritionInfo(100, 1, 2, 3, 4));
    }

    /// <summary>What was eaten is one recipe, so its figures can follow the servings without a new calculation.</summary>
    [Fact]
    public void Update_WithOtherServingsOnRecipeOverride_ScalesFigures()
    {
        var entry = NewEntry();
        entry.ApplyOverride(RecipeId.New(), []);
        entry.KeepEatenNutrition(new NutritionInfo(100, 1, 2, 3, 4), NutritionInfo.Zero);

        entry.Update(entry.Date, entry.MealSlotId, entry.RecipeId.ShouldNotBeNull(), 2m, null, null, null);

        entry.EatenNutrition.ShouldBe(new NutritionInfo(200, 2, 4, 6, 8));
    }

    /// <summary>With extra products, the servings change the recipe part only, however often they change.</summary>
    [Fact]
    public void Update_WithOtherServingsOnMix_ScalesRecipePartOnly()
    {
        var entry = NewEntry();
        entry.ApplyOverride(RecipeId.New(), [(ProductId.New(), 50m, "g")]);
        entry.KeepEatenNutrition(new NutritionInfo(400, 10, 20, 30, 40), new NutritionInfo(100, 1, 2, 3, 4));

        entry.Update(entry.Date, entry.MealSlotId, entry.RecipeId.ShouldNotBeNull(), 2m, null, null, null);
        var doubled = entry.EatenNutrition;
        entry.Update(entry.Date, entry.MealSlotId, entry.RecipeId.ShouldNotBeNull(), 3m, null, null, null);

        doubled.ShouldBe(new NutritionInfo(900, 21, 42, 63, 84));
        entry.EatenNutrition.ShouldBe(new NutritionInfo(1300, 31, 62, 93, 124));
    }

    /// <summary>The planned recipe was not eaten, so changing it says nothing about the figures.</summary>
    [Fact]
    public void Update_WithOtherPlannedRecipeOnOverride_KeepsFigures()
    {
        var entry = NewEntry();
        entry.ApplyOverride(RecipeId.New(), []);
        entry.KeepEatenNutrition(new NutritionInfo(100, 1, 2, 3, 4), NutritionInfo.Zero);

        entry.Update(entry.Date, entry.MealSlotId, RecipeId.New(), entry.Servings, null, null, null);

        entry.EatenNutrition.ShouldBe(new NutritionInfo(100, 1, 2, 3, 4));
    }

    /// <summary>The same override again, with lines in another order and an alias of the unit, keeps the figures.</summary>
    [Fact]
    public void ApplyOverride_WithSameContent_KeepsFigures()
    {
        var entry = NewEntry();
        var (recipe, first, second) = (RecipeId.New(), ProductId.New(), ProductId.New());
        entry.ApplyOverride(recipe, [(first, 0.0125m, "kg"), (second, 50m, "g")]);
        entry.KeepEatenNutrition(new NutritionInfo(100, 1, 2, 3, 4), NutritionInfo.Zero);

        entry.ApplyOverride(recipe, [(second, 50m, "grams"), (first, 0.0125m, "kg")]);

        entry.EatenNutrition.ShouldBe(new NutritionInfo(100, 1, 2, 3, 4));
    }

    /// <summary>The same products in another order take the new order; what was eaten is the same, so the figures stay.</summary>
    [Fact]
    public void ApplyOverride_WithSameProductsInOtherOrder_TakesNewOrderAndKeepsFigures()
    {
        var entry = NewEntry();
        var (first, second) = (ProductId.New(), ProductId.New());
        entry.ApplyOverride(null, [(first, 50m, "g"), (second, 20m, "g")]);
        entry.KeepEatenNutrition(NutritionInfo.Zero, new NutritionInfo(100, 1, 2, 3, 4));

        entry.ApplyOverride(null, [(second, 20m, "g"), (first, 50m, "g")]);

        entry.ActualProducts.OrderBy(p => p.Position).Select(p => p.ProductId).ShouldBe([second, first]);
        entry.EatenNutrition.ShouldBe(new NutritionInfo(100, 1, 2, 3, 4));
    }

    /// <summary>An override that differs in recipe, amount or lines drops the figures.</summary>
    /// <param name="sameRecipe">Whether the recipe stays.</param>
    /// <param name="amount">New amount of the product line.</param>
    /// <param name="lines">How often the line is listed.</param>
    [Theory]
    [InlineData(false, 50, 1)]
    [InlineData(true, 60, 1)]
    [InlineData(true, 50, 2)]
    public void ApplyOverride_WithOtherContent_DropsFigures(bool sameRecipe, int amount, int lines)
    {
        var entry = NewEntry();
        var (recipe, product) = (RecipeId.New(), ProductId.New());
        entry.ApplyOverride(recipe, [(product, 50m, "g")]);
        entry.KeepEatenNutrition(new NutritionInfo(100, 1, 2, 3, 4), NutritionInfo.Zero);

        entry.ApplyOverride(sameRecipe ? recipe : RecipeId.New(), [.. Enumerable.Repeat((product, (decimal)amount, "g"), lines)]);

        entry.EatenNutrition.ShouldBeNull();
    }

    /// <summary>Servings and amounts are held as the database stores them; a small one does not become zero.</summary>
    /// <param name="entered">Servings and amount as entered.</param>
    /// <param name="servings">Servings held.</param>
    /// <param name="amount">Amount held.</param>
    [Theory]
    [InlineData("0.125", "0.13", "0.125")]
    [InlineData("0.0125", "0.01", "0.013")]
    [InlineData("0.0001", "0.01", "0.001")]
    public void Amounts_AreRoundedAsStored(string entered, string servings, string amount)
    {
        decimal value = decimal.Parse(entered, System.Globalization.CultureInfo.InvariantCulture);
        var created = MealEntry.Create(MealEntryId.New(), Guid.NewGuid(), new DateOnly(2026, 1, 15),
            MealSlotId.New(), RecipeId.New(), value, null, null, null, TestClock.UtcNow);
        var updated = NewEntry();

        updated.Update(updated.Date, updated.MealSlotId, updated.RecipeId.ShouldNotBeNull(), value, null, null, null);
        updated.ApplyOverride(null, [(ProductId.New(), value, "kg")]);

        decimal expected = decimal.Parse(servings, System.Globalization.CultureInfo.InvariantCulture);
        created.Servings.ShouldBe(expected);
        updated.Servings.ShouldBe(expected);
        updated.ActualProducts.Single().Amount.ShouldBe(decimal.Parse(amount, System.Globalization.CultureInfo.InvariantCulture));
    }
}
