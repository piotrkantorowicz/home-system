namespace DietPlanner.UnitTests.Domain;

using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Exceptions;
using DietPlanner.Domain.ValueObjects;

/// <summary>Domain rules of a snack: products eaten without a planned recipe.</summary>
public sealed class SnackTests
{
    private static readonly NutritionInfo Figures = new(100, 1, 2, 3, 4);
    private static readonly ProductId Banana = ProductId.New();

    /// <summary>A new snack is eaten and holds its products, without a recipe.</summary>
    [Fact]
    public void RecordSnack_IsEatenWithoutRecipe()
    {
        MealEntry snack = NewSnack();

        snack.IsSnack.ShouldBeTrue();
        snack.IsEaten.ShouldBeTrue();
        snack.RecipeId.ShouldBeNull();
        snack.ActualProducts.ShouldHaveSingleItem().ProductId.ShouldBe(Banana);
    }

    /// <summary>A snack without a product is refused.</summary>
    [Fact]
    public void RecordSnack_WithoutProducts_ThrowsDomainException()
        => Should.Throw<DietPlannerDomainException>(() => MealEntry.RecordSnack(
            MealEntryId.New(), Guid.CreateVersion7(), new DateOnly(2026, 1, 15), MealSlotId.New(), [], null, null, TestClock.UtcNow));

    /// <summary>Nothing brings a snack to a state without products, or turns it into a planned meal.</summary>
    [Fact]
    public void Snack_RefusesWhatNeedsAPlan()
    {
        MealEntry snack = NewSnack();

        Should.Throw<DietPlannerDomainException>(snack.Reset);
        Should.Throw<DietPlannerDomainException>(snack.MarkDone);
        Should.Throw<DietPlannerDomainException>(() => snack.ApplyOverride(null, []));
        Should.Throw<DietPlannerDomainException>(() => snack.ApplyOverride(RecipeId.New(), []));
        Should.Throw<DietPlannerDomainException>(() => snack.Update(snack.Date, snack.MealSlotId, RecipeId.New(), 1m, null, null, null));
        Should.Throw<DietPlannerDomainException>(() => snack.UpdateSnack(snack.Date, snack.MealSlotId, [], null, null, TestClock.UtcNow));

        snack.ActualProducts.ShouldHaveSingleItem();
        snack.IsEaten.ShouldBeTrue();
    }

    /// <summary>Moving a snack keeps its figures; another amount drops them.</summary>
    /// <param name="amount">New amount of the product.</param>
    /// <param name="kept">Whether the figures stay.</param>
    [Theory]
    [InlineData(120, true)]
    [InlineData(60, false)]
    public void UpdateSnack_KeepsFiguresOfTheSameProducts(int amount, bool kept)
    {
        MealEntry snack = NewSnack();
        snack.KeepEatenNutrition(NutritionInfo.Zero, Figures);

        snack.UpdateSnack(snack.Date.AddDays(1), MealSlotId.New(), [(Banana, amount, "g")], "note", new TimeOnly(16, 0), TestClock.UtcNow);

        snack.Date.ShouldBe(new DateOnly(2026, 1, 16));
        snack.EatenNutrition.ShouldBe(kept ? Figures : null);
    }

    /// <summary>A snack is already eaten: tomorrow by UTC is the last day, because zones ahead of it may be there.</summary>
    [Fact]
    public void Snack_AfterTomorrow_ThrowsDomainException()
    {
        DateOnly tomorrow = DateOnly.FromDateTime(TestClock.UtcNow).AddDays(1);
        MealEntry snack = NewSnack();

        snack.UpdateSnack(tomorrow, snack.MealSlotId, [(Banana, 120m, "g")], null, null, TestClock.UtcNow);
        Should.Throw<DietPlannerDomainException>(() => snack.UpdateSnack(
            tomorrow.AddDays(1), snack.MealSlotId, [(Banana, 120m, "g")], null, null, TestClock.UtcNow));
        Should.Throw<DietPlannerDomainException>(() => MealEntry.RecordSnack(MealEntryId.New(), Guid.CreateVersion7(),
            tomorrow.AddDays(1), MealSlotId.New(), [(Banana, 120m, "g")], null, null, TestClock.UtcNow));

        snack.Date.ShouldBe(tomorrow);
    }

    /// <summary>A planned meal is not a snack.</summary>
    [Fact]
    public void UpdateSnack_OnPlannedMeal_ThrowsDomainException()
    {
        MealEntry meal = MealEntry.Create(MealEntryId.New(), Guid.CreateVersion7(), new DateOnly(2026, 1, 15),
            MealSlotId.New(), RecipeId.New(), 1m, null, null, null, TestClock.UtcNow);

        Should.Throw<DietPlannerDomainException>(() => meal.UpdateSnack(meal.Date, meal.MealSlotId, [(Banana, 1m, "g")], null, null, TestClock.UtcNow));
    }

    private static MealEntry NewSnack() => MealEntry.RecordSnack(
        MealEntryId.New(), Guid.CreateVersion7(), new DateOnly(2026, 1, 15), MealSlotId.New(), [(Banana, 120m, "g")], null, null, TestClock.UtcNow);
}
