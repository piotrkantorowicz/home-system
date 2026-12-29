namespace DietPlanner.Application.Queries.GetMealEntries;

using DietPlanner.Application.Households;
using DietPlanner.Application.Images;
using DietPlanner.Application.Nutrition;
using DietPlanner.Application.Persistence;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class GetMealEntriesQueryHandler(
    IDietPlannerReadDbContext dbContext,
    HouseholdRosterProvider households,
    IMealNutritionService nutrition) : IQueryHandler<GetMealEntriesQuery, IReadOnlyList<MealEntryDto>>
{
    private const string HiddenRecipeName = "Private recipe";
    private const string HiddenProductName = "Private product";

    public async Task<IReadOnlyList<MealEntryDto>> HandleAsync(
        GetMealEntriesQuery query, CancellationToken ct = default)
    {
        var personId = query.ForPersonId ?? query.PersonId;
        HouseholdRoster roster = await households.GetAsync(query.PersonId, query.AuthSubject, ct);
        if (!roster.IsMember(personId))
            throw new ForbiddenException("You can only view the meal plan of your own household members.");
        // Another person's private recipe or product stays in the plan, but without its name.
        var caller = query.AuthSubject;

        var meals = dbContext.MealEntries.AsNoTracking();
        if (query.MealId is { } rawMealId)
        {
            var mealId = MealEntryId.From(rawMealId);
            meals = meals.Where(me => me.Id == mealId);
            // A meal outside the household stays not found, like one that does not exist.
            if (query.ForPersonId is null
                && await meals.Select(me => (Guid?)me.PersonId).FirstOrDefaultAsync(ct) is { } owner && roster.IsMember(owner))
                personId = owner;
        }

        var personName = roster.NameOf(personId);

        // Phase 1 — pull entries + denormalised slot/recipe/actual-recipe/actual-product data.
        var rows = await meals
            .Where(me => me.PersonId == personId
                && (query.From == null || me.Date >= query.From)
                && (query.To == null || me.Date <= query.To))
            // Left join: a snack has no recipe.
            .LeftJoin(dbContext.Recipes.AsNoTracking().IgnoreQueryFilters(),
                me => me.RecipeId,
                r => r.Id,
                (me, r) => new
                {
                    me,
                    RecipeName = r == null ? null : r.Name,
                    RecipeHidden = r != null && r.Visibility == Visibility.Private && r.CreatedByUserId != caller,
                    RecipeDeleted = r != null && r.DeletedAt != null,
                })
            .Join(dbContext.MealSlots.AsNoTracking(),
                x => x.me.MealSlotId,
                s => s.Id,
                (x, s) => new RowProjection
                {
                    Id = x.me.Id,
                    Date = x.me.Date,
                    MealSlotId = x.me.MealSlotId,
                    SlotName = s.Name,
                    SlotDefaultTime = s.DefaultTime,
                    SlotSortOrder = s.SortOrder,
                    RecipeId = x.me.RecipeId,
                    RecipeName = x.RecipeName,
                    RecipeHidden = x.RecipeHidden,
                    RecipeDeleted = x.RecipeDeleted,
                    Servings = x.me.Servings,
                    Notes = x.me.Notes,
                    MealTime = x.me.MealTime,
                    SequenceOrder = x.me.SequenceOrder,
                    CreatedAt = x.me.CreatedAt,
                    Status = x.me.Status,
                    ActualRecipeId = x.me.ActualRecipeId,
                    EatenNutrition = x.me.EatenNutrition,
                    ActualProducts = x.me.ActualProducts
                        .Join(dbContext.Products.AsNoTracking().IgnoreQueryFilters(),
                            ap => ap.ProductId,
                            p => p.Id,
                            (ap, p) => new ActualProductRow
                            {
                                Id = ap.Id,
                                ProductId = ap.ProductId,
                                ProductName = p.Name,
                                Hidden = p.Visibility == Visibility.Private && p.CreatedByUserId != caller,
                                Amount = ap.Amount,
                                Unit = ap.Unit,
                                Position = ap.Position,
                            })
                        .OrderBy(ap => ap.Position)
                        .ThenBy(ap => ap.Id)
                        .ToList(),
                })
            .OrderBy(x => x.Date)
            .ThenBy(x => x.SlotSortOrder)
            .ThenBy(x => x.SequenceOrder)
            .ToListAsync(ct);

        if (rows.Count == 0) return [];

        // Phase 2 — load the actual recipes.
        var actualRecipeIds = rows
            .Where(r => r.ActualRecipeId is not null)
            .Select(r => r.ActualRecipeId!)
            .Distinct()
            .ToList();

        var actualRecipes = actualRecipeIds.Count == 0
            ? []
            : await dbContext.Recipes
                .AsNoTracking()
                .IgnoreQueryFilters()
                .Where(r => actualRecipeIds.Contains(r.Id))
                .Select(r => new ActualRecipeRow
                {
                    Id = r.Id,
                    Name = r.Name,
                    Hidden = r.Visibility == Visibility.Private && r.CreatedByUserId != caller,
                })
                .ToDictionaryAsync(r => r.Id, ct);

        // The recipes the caller can open now, with their photo: the rule of the image endpoint and of planning a
        // meal. The query filter leaves deleted ones out.
        LibraryAccess library = roster.LibraryAccessFor(query.AuthSubject);
        var shownRecipeIds = rows.Select(r => r.RecipeId).OfType<RecipeId>().Concat(actualRecipeIds).Distinct().ToList();
        var readable = await library.Visible(dbContext.Recipes.AsNoTracking())
            .Where(r => shownRecipeIds.Contains(r.Id))
            .Select(r => new { r.Id, r.Image })
            .ToDictionaryAsync(r => r.Id, r => RecipeImageDto.From(r.Image), ct);

        // Phase 3 — project rows into DTOs with their macros.
        // A modified meal's own figures are what was eaten, so what was planned is calculated beside them.
        var modified = rows.Where(r => r.Status == MealEntryStatus.Modified).ToList();
        var totals = await nutrition.GetAsync(
            [.. rows.Select(ToNutritionSource), .. modified.Select(ToPlannedSource)], ct);
        var planned = modified
            .Zip(totals.Skip(rows.Count))
            .ToDictionary(x => x.First.Id, x => x.Second.Calories);
        return rows
            .Zip(totals, (row, total) => BuildDto(
                row, personId, personName, actualRecipes, readable, total,
                planned.GetValueOrDefault(row.Id, total.Calories)))
            .ToList();
    }

    private static MealNutritionSource ToNutritionSource(RowProjection row) => new()
    {
        Date = row.Date,
        Status = row.Status,
        Servings = row.Servings,
        PlannedRecipeId = row.RecipeId,
        ActualRecipeId = row.ActualRecipeId,
        ActualProducts = row.ActualProducts.ConvertAll(
            ap => new MealNutritionProduct { ProductId = ap.ProductId, Amount = ap.Amount, Unit = ap.Unit }),
        EatenNutrition = row.EatenNutrition,
    };

    private static MealNutritionSource ToPlannedSource(RowProjection row) => new()
    {
        Date = row.Date,
        Status = MealEntryStatus.Planned,
        Servings = row.Servings,
        PlannedRecipeId = row.RecipeId,
    };

    private static MealEntryDto BuildDto(
        RowProjection row,
        Guid personId,
        string? personName,
        Dictionary<RecipeId, ActualRecipeRow> actualRecipes,
        Dictionary<RecipeId, RecipeImageDto?> readable,
        NutritionInfo total,
        decimal plannedCalories)
    {
        ActualRecipeDto? actualRecipe = null;
        if (row.ActualRecipeId is not null
            && actualRecipes.TryGetValue(row.ActualRecipeId, out var actual))
        {
            actualRecipe = new ActualRecipeDto(
                actual.Id.Value,
                actual.Hidden ? HiddenRecipeName : actual.Name,
                readable.GetValueOrDefault(actual.Id),
                actual.Hidden,
                readable.ContainsKey(actual.Id));
        }

        return new MealEntryDto(
            row.Id.Value,
            personId,
            personName,
            row.Date,
            row.MealSlotId.Value,
            row.SlotName,
            row.SlotDefaultTime,
            row.SlotSortOrder,
            row.RecipeId?.Value,
            row.RecipeHidden ? HiddenRecipeName : row.RecipeName,
            row.Servings,
            row.Notes,
            row.MealTime,
            row.SequenceOrder,
            row.CreatedAt,
            row.Status.ToString(),
            actualRecipe,
            row.ActualProducts
                .Select(ap => new ActualProductDto(
                    ap.Id.Value,
                    ap.ProductId.Value,
                    ap.Hidden ? HiddenProductName : ap.ProductName,
                    ap.Amount,
                    ap.Unit,
                    ap.Hidden))
                .ToList(),
            Math.Round(total.Calories, 1),
            Math.Round(total.Protein, 1),
            Math.Round(total.Carbs, 1),
            Math.Round(total.Fat, 1),
            Math.Round(total.Fiber, 1),
            row.RecipeId is null ? null : readable.GetValueOrDefault(row.RecipeId),
            row.RecipeHidden,
            row.RecipeDeleted,
            row.RecipeId is not null && readable.ContainsKey(row.RecipeId),
            Math.Round(plannedCalories, 1));
    }

    private sealed class RowProjection
    {
        public MealEntryId Id { get; init; } = default!;
        public DateOnly Date { get; init; }
        public MealSlotId MealSlotId { get; init; } = default!;
        public string SlotName { get; init; } = default!;
        public TimeOnly SlotDefaultTime { get; init; }
        public int SlotSortOrder { get; init; }
        public RecipeId? RecipeId { get; init; }
        public string? RecipeName { get; init; }
        public bool RecipeHidden { get; init; }
        public bool RecipeDeleted { get; init; }
        public decimal Servings { get; init; }
        public string? Notes { get; init; }
        public TimeOnly? MealTime { get; init; }
        public int? SequenceOrder { get; init; }
        public DateTime CreatedAt { get; init; }
        public MealEntryStatus Status { get; init; }
        public RecipeId? ActualRecipeId { get; init; }
        public NutritionInfo? EatenNutrition { get; init; }
        public List<ActualProductRow> ActualProducts { get; init; } = [];
    }

    private sealed class ActualRecipeRow
    {
        public RecipeId Id { get; init; } = default!;
        public string Name { get; init; } = default!;
        public bool Hidden { get; init; }
    }

    private sealed class ActualProductRow
    {
        public MealEntryActualProductId Id { get; init; } = default!;
        public int Position { get; init; }
        public ProductId ProductId { get; init; } = default!;
        public string ProductName { get; init; } = default!;
        public bool Hidden { get; init; }
        public decimal Amount { get; init; }
        public string Unit { get; init; } = default!;
    }
}
