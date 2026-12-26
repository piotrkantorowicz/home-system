namespace DietPlanner.Application.Nutrition;

using System.Linq.Expressions;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.ValueObjects;

/// <summary>The parts of a meal entry its nutrition figures depend on.</summary>
internal sealed class MealNutritionSource
{
    /// <summary>Projects an entry; use it in a query's <c>Select</c>.</summary>
    public static readonly Expression<Func<MealEntry, MealNutritionSource>> FromEntry = me => new MealNutritionSource
    {
        Date = me.Date,
        Status = me.Status,
        Servings = me.Servings,
        PlannedRecipeId = me.RecipeId,
        ActualRecipeId = me.ActualRecipeId,
        ActualProducts = me.ActualProducts
            .Select(ap => new MealNutritionProduct { ProductId = ap.ProductId, Amount = ap.Amount, Unit = ap.Unit })
            .ToList(),
        EatenNutrition = me.EatenNutrition,
    };

    public DateOnly Date { get; init; }
    public MealEntryStatus Status { get; init; }
    public decimal Servings { get; init; }
    public RecipeId PlannedRecipeId { get; init; } = default!;
    public RecipeId? ActualRecipeId { get; init; }
    public List<MealNutritionProduct> ActualProducts { get; init; } = [];
    public NutritionInfo? EatenNutrition { get; init; }

    public bool IsEaten => Status != MealEntryStatus.Planned;
    /// <summary>Figures kept from when the meal was eaten; <see langword="null"/> means they come from the current products.</summary>
    public NutritionInfo? KeptNutrition => IsEaten ? EatenNutrition : null;
    public RecipeId? EffectiveRecipeId => Status == MealEntryStatus.Modified ? ActualRecipeId : PlannedRecipeId;
}
