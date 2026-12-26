namespace DietPlanner.UnitTests.Application.ImportPlanning;

using DietPlanner.Application.Commands.ValidateImport;
using DietPlanner.Application.ImportPlanning;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;

/// <summary>Unit tests for <c>ImportPlanResolver</c>: catalog, schedule and diary repositories are substituted with NSubstitute.</summary>
public sealed class ImportPlanResolverTests
{
    private const string UserId = "user-1";
    private static readonly Guid PersonId = Guid.Parse("0199a1b2-0000-7000-8000-000000000001");
    private static readonly string[] SixSlots = ["Breakfast", "Second breakfast", "Lunch", "Snack", "Dinner", "Supper"];

    private readonly IProductRepository _products = Substitute.For<IProductRepository>();
    private readonly IRecipeRepository _recipes = Substitute.For<IRecipeRepository>();
    private readonly IMealEntryRepository _meals = Substitute.For<IMealEntryRepository>();
    private readonly IMealScheduleConfigRepository _schedules = Substitute.For<IMealScheduleConfigRepository>();
    private readonly ImportPlanResolver _sut;

    /// <summary>Builds the system under test over an empty catalog and diary.</summary>
    public ImportPlanResolverTests()
    {
        _products.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>()).Returns([]);
        _recipes.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>()).Returns([]);
        _meals.GetOccupiedSlotsAsync(PersonId, Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>()).Returns([]);
        _sut = new ImportPlanResolver(_products, _recipes, _meals, _schedules);
    }

    /// <summary>Energy above what 100 g can hold is an import error.</summary>
    [Fact]
    public async Task ResolveAsync_CaloriesAboveTheMaximum_IsAnError()
    {
        GivenSchedule(SixSlots);
        var import = new ImportDto([ProductDef("Oats") with { CaloriesPer100g = 901m }], [], []);

        var result = await ResolveAsync(import, strict: false);

        result.Issues.ShouldContain(i => i.Path == "products[0].caloriesPer100g" && i.Severity == ImportPlanResolver.Error);
    }

    /// <summary>Every other number above its limit is an import error on its own path.</summary>
    [Fact]
    public async Task ResolveAsync_NumbersAboveTheirLimits_AreErrors()
    {
        GivenSchedule("Lunch");
        var product = ProductDef("Oats") with
        {
            ProteinPer100g = 101m,
            CarbsPer100g = 101m,
            FatPer100g = 101m,
            FiberPer100g = 101m,
            DensityGramsPerMl = 11m,
            GramPerPiece = 100_001m,
        };
        var recipe = RecipeDef("Porridge", ("Oats", 100_001m, "g")) with { Servings = 1_001 };
        var import = new ImportDto([product], [recipe], [new ImportScheduleDto("2026-10-01", [new ImportMealDto("Lunch", "Porridge", 51m, null)])]);

        var result = await ResolveAsync(import, strict: false);

        result.Issues.Where(i => i.Severity == ImportPlanResolver.Error).Select(i => i.Path).ShouldBe(
        [
            "products[0].proteinPer100g", "products[0].carbsPer100g", "products[0].fatPer100g", "products[0].fiberPer100g",
            "products[0].densityGramsPerMl", "products[0].gramPerPiece",
            "recipes[0].servings", "recipes[0].ingredients[0].amount", "schedule[0].meals[0].servings",
        ], ignoreOrder: true);
    }

    /// <summary>A whole month of six meals a day with new catalog definitions resolves in strict mode.</summary>
    [Fact]
    public async Task ResolveAsync_StrictMonthOf186MealsWithNewCatalog_ResolvesEverything()
    {
        GivenSchedule(SixSlots);
        var recipes = SixSlots.Select(s => RecipeDef($"{s} bowl", ("Oats", 50m, "g"), ("Milk", 200m, "ml"))).ToList();
        var schedule = Enumerable.Range(1, 31)
            .Select(d => new ImportScheduleDto($"2026-10-{d:00}", [.. SixSlots.Select(s => new ImportMealDto(s, $"{s} bowl", 1m, null))]))
            .ToList();
        var import = new ImportDto([ProductDef("Oats"), ProductDef("Milk", unit: "ml")], recipes, schedule);

        var result = await ResolveAsync(import, strict: true);

        result.Issues.ShouldBeEmpty();
        result.Meals.Count.ShouldBe(186);
        result.Products.ShouldAllBe(p => p.IsNew);
        result.Recipes.ShouldAllBe(r => r.IsNew && r.Ingredients.Count == 2);
        result.CreatesOtherSlot.ShouldBeFalse();
    }

    /// <summary>Ingredients that name a product of the same file point at that product's pre-assigned id.</summary>
    [Fact]
    public async Task ResolveAsync_IngredientNamesBatchProduct_UsesItsAssignedId()
    {
        GivenSchedule("Lunch");
        var import = new ImportDto([ProductDef("Rice")], [RecipeDef("Rice bowl", ("RICE", 80m, "g"))], []);

        var result = await ResolveAsync(import, strict: true);

        result.Recipes.Single().Ingredients.Single().ProductId.ShouldBe(result.Products.Single().Id);
    }

    /// <summary>An ingredient whose product exists nowhere is an indexed error in both modes, never a skipped line.</summary>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ResolveAsync_IngredientProductUnknown_ReportsIndexedError(bool strict)
    {
        GivenSchedule("Lunch");
        var import = new ImportDto([], [RecipeDef("Soup", ("Leek", 100m, "g"), ("Ghost", 10m, "g"))], []);

        var result = await ResolveAsync(import, strict);

        ShouldHaveError(result, "recipes[0].ingredients[1].product");
    }

    /// <summary>A meal whose recipe exists nowhere is an indexed error in both modes.</summary>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ResolveAsync_MealRecipeUnknown_ReportsIndexedError(bool strict)
    {
        GivenSchedule("Lunch");
        var import = new ImportDto([], [], [Day("2026-10-01", ("Lunch", "Phantom")), Day("2026-10-02", ("Lunch", "Phantom"))]);

        var result = await ResolveAsync(import, strict);

        ShouldHaveError(result, "schedule[1].meals[0].recipe");
        result.Meals.ShouldBeEmpty();
    }

    /// <summary>Existing catalog items resolve by name regardless of case and are reused.</summary>
    [Fact]
    public async Task ResolveAsync_MealNamesCatalogRecipe_ReusesIt()
    {
        GivenSchedule("Lunch");
        var existing = ExistingRecipe("Chicken Curry");
        _recipes.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>()).Returns([existing]);
        var import = new ImportDto([], [], [Day("2026-10-01", ("lunch", "chicken curry"))]);

        var result = await ResolveAsync(import, strict: true);

        result.Issues.ShouldBeEmpty();
        result.Meals.Single().RecipeId.ShouldBe(existing.Id);
        result.Meals.Single().SlotName.ShouldBe("Lunch");
    }

    /// <summary>Two catalog products matching one name are an ambiguity: an error when strict, a warning otherwise.</summary>
    [Theory]
    [InlineData(true, "error")]
    [InlineData(false, "warning")]
    public async Task ResolveAsync_CatalogNameAmbiguous_ReportsBySeverity(bool strict, string severity)
    {
        GivenSchedule("Lunch");
        _products.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>())
            .Returns([ExistingProduct("Tofu"), ExistingProduct("TOFU")]);
        var import = new ImportDto([], [RecipeDef("Stir fry", ("tofu", 150m, "g"))], []);

        var result = await ResolveAsync(import, strict);

        result.Issues.ShouldContain(i => i.Severity == severity && i.Category == "conflict" && i.Path == "recipes[0].ingredients[0].product");
    }

    /// <summary>A same-name product with different nutrition is reused unchanged and the difference is called out.</summary>
    [Fact]
    public async Task ResolveAsync_ExistingProductDiffers_WarnsAndReuses()
    {
        GivenSchedule("Lunch");
        var existing = ExistingProduct("Butter", calories: 717m);
        _products.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>()).Returns([existing]);

        var result = await ResolveAsync(new ImportDto([ProductDef("Butter", calories: 700m)], [], []), strict: true);

        result.Products.Single().ShouldSatisfyAllConditions(p => p.IsNew.ShouldBeFalse(), p => p.Id.ShouldBe(existing.Id));
        result.Issues.ShouldHaveSingleItem().ShouldSatisfyAllConditions(
            i => i.Severity.ShouldBe("warning"),
            i => i.Message.ShouldContain("caloriesPer100g"));
    }

    /// <summary>Dates must be ISO calendar days.</summary>
    [Theory]
    [InlineData("2026/10/01")]
    [InlineData("01-10-2026")]
    [InlineData("2026-02-30")]
    public async Task ResolveAsync_DateNotIso_ReportsIndexedError(string date)
    {
        GivenSchedule("Lunch");

        var result = await ResolveAsync(new ImportDto([], [], [new ImportScheduleDto(date, [])]), strict: false);

        ShouldHaveError(result, "schedule[0].date");
    }

    /// <summary>An unsupported unit stops the import in both modes.</summary>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ResolveAsync_UnitUnsupported_ReportsError(bool strict)
    {
        GivenSchedule("Lunch");
        var import = new ImportDto([ProductDef("Flour", unit: "handful")], [RecipeDef("Bread", ("Flour", 2m, "handful"))], []);

        var result = await ResolveAsync(import, strict);

        ShouldHaveError(result, "products[0].unit");
        ShouldHaveError(result, "recipes[0].ingredients[0].unit");
    }

    /// <summary>A new product measured in pieces needs a weight per piece.</summary>
    [Fact]
    public async Task ResolveAsync_NewPieceProductWithoutWeight_ReportsError()
    {
        GivenSchedule("Lunch");

        var result = await ResolveAsync(new ImportDto([ProductDef("Egg", unit: "piece")], [], []), strict: false);

        ShouldHaveError(result, "products[0].gramPerPiece");
    }

    /// <summary>Without a schedule, strict mode rejects the plan; legacy mode warns that a default one will be created.</summary>
    [Theory]
    [InlineData(true, "error")]
    [InlineData(false, "warning")]
    public async Task ResolveAsync_ScheduleMissing_ReportsBySeverity(bool strict, string severity)
    {
        _recipes.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>()).Returns([ExistingRecipe("Toast")]);

        var result = await ResolveAsync(new ImportDto([], [], [Day("2026-10-01", ("Breakfast", "Toast"))]), strict);

        result.Issues.ShouldContain(i => i.Severity == severity && i.Path == "schedule");
        result.Schedule.ShouldBeNull();
    }

    /// <summary>An unknown meal type is an error when strict; legacy mode plans it into a new "Other" slot.</summary>
    [Theory]
    [InlineData(true, "error")]
    [InlineData(false, "warning")]
    public async Task ResolveAsync_MealTypeUnknown_ReportsBySeverity(bool strict, string severity)
    {
        GivenSchedule("Lunch");
        _recipes.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>()).Returns([ExistingRecipe("Toast")]);

        var result = await ResolveAsync(new ImportDto([], [], [Day("2026-10-01", ("brunch", "Toast"))]), strict);

        result.Issues.ShouldContain(i => i.Severity == severity && i.Path == "schedule[0].meals[0].type");
        result.CreatesOtherSlot.ShouldBeTrue();
    }

    /// <summary>A slot that already holds a planned meal is a conflict when strict, unless appending is chosen.</summary>
    [Theory]
    [InlineData(true, false, "error")]
    [InlineData(true, true, "warning")]
    [InlineData(false, false, "warning")]
    public async Task ResolveAsync_SlotOccupied_ReportsBySeverity(bool strict, bool append, string severity)
    {
        var schedule = GivenSchedule("Lunch");
        var recipe = ExistingRecipe("Toast");
        _recipes.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>()).Returns([recipe]);
        _meals.GetOccupiedSlotsAsync(PersonId, new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 2), Arg.Any<CancellationToken>())
            .Returns([(new DateOnly(2026, 10, 2), schedule.Slots.Single().Id)]);
        var import = new ImportDto([], [], [Day("2026-10-01", ("Lunch", "Toast")), Day("2026-10-02", ("Lunch", "Toast"))]);

        var result = await _sut.ResolveAsync(import, UserId, PersonId, strict, append, TestContext.Current.CancellationToken);

        result.Issues.ShouldHaveSingleItem().ShouldSatisfyAllConditions(
            i => i.Severity.ShouldBe(severity),
            i => i.Category.ShouldBe("conflict"),
            i => i.Path.ShouldBe("schedule[1].meals[0].type"));
    }

    /// <summary>Two meals of the file in one slot are a conflict when strict, unless appending is chosen.</summary>
    [Theory]
    [InlineData(true, false, true)]
    [InlineData(true, true, false)]
    [InlineData(false, false, false)]
    public async Task ResolveAsync_SlotRepeatedInFile_RejectsOnlyWhenOccupiedIsError(bool strict, bool append, bool rejected)
    {
        GivenSchedule("Lunch");
        _recipes.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>()).Returns([ExistingRecipe("Toast")]);
        var import = new ImportDto([], [], [Day("2026-10-01", ("Lunch", "Toast"), ("Lunch", "Toast"))]);

        var result = await _sut.ResolveAsync(import, UserId, PersonId, strict, append, TestContext.Current.CancellationToken);

        result.Issues.Any(i => i.Severity == "error" && i.Path == "schedule[0].meals[1].type").ShouldBe(rejected);
    }

    /// <summary>A reused recipe's unresolvable file ingredient blocks only a strict import; legacy mode warns and reuses.</summary>
    [Theory]
    [InlineData(true, "error")]
    [InlineData(false, "warning")]
    public async Task ResolveAsync_ReusedRecipeIngredientUnknown_ReportsBySeverity(bool strict, string severity)
    {
        GivenSchedule("Lunch");
        var existing = ExistingRecipe("Oatmeal");
        _recipes.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>()).Returns([existing]);
        var import = new ImportDto([], [RecipeDef("Oatmeal", ("Oats", 50m, "g"))], []);

        var result = await ResolveAsync(import, strict);

        result.Issues.ShouldContain(i => i.Severity == severity && i.Path == "recipes[0].ingredients[0].product");
        result.HasErrors.ShouldBe(strict);
        result.Recipes.Single().Id.ShouldBe(existing.Id);
    }

    /// <summary>Strict mode bounds a plan to 31 consecutive days; legacy mode does not.</summary>
    [Theory]
    [InlineData(true, true)]
    [InlineData(false, false)]
    public async Task ResolveAsync_ScheduleSpans32Days_RejectsOnlyWhenStrict(bool strict, bool rejected)
    {
        GivenSchedule("Lunch");
        _recipes.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>()).Returns([ExistingRecipe("Toast")]);
        var import = new ImportDto([], [], [Day("2026-10-01", ("Lunch", "Toast")), Day("2026-11-01", ("Lunch", "Toast"))]);

        var result = await ResolveAsync(import, strict);

        result.HasErrors.ShouldBe(rejected);
    }

    /// <summary>An oversized strict payload is rejected before the catalog is queried.</summary>
    [Fact]
    public async Task ResolveAsync_StrictWithTooManyMeals_RejectsWithoutQueryingCatalog()
    {
        var meals = Enumerable.Range(0, ImportPlanResolver.MaxMeals + 1).Select(_ => new ImportMealDto("Lunch", "Toast", 1m, null)).ToList();

        var result = await ResolveAsync(new ImportDto([], [], [new ImportScheduleDto("2026-10-01", meals)]), strict: true);

        ShouldHaveError(result, "schedule");
        await _recipes.DidNotReceiveWithAnyArgs().GetByNamesAsync(default!, default!, TestContext.Current.CancellationToken);
    }

    /// <summary>A repeated product name keeps the last definition; strict mode rejects the repetition.</summary>
    [Theory]
    [InlineData(true, "error")]
    [InlineData(false, "warning")]
    public async Task ResolveAsync_ProductRepeated_KeepsLastDefinition(bool strict, string severity)
    {
        GivenSchedule("Lunch");

        var result = await ResolveAsync(new ImportDto([ProductDef("Egg", calories: 1m), ProductDef("egg", calories: 155m)], [], []), strict);

        result.Products.ShouldHaveSingleItem().Definition.CaloriesPer100g.ShouldBe(155m);
        result.Issues.ShouldContain(i => i.Severity == severity && i.Path == "products[1].name");
    }

    private Task<ResolvedImport> ResolveAsync(ImportDto import, bool strict)
        => _sut.ResolveAsync(import, UserId, PersonId, strict, appendToOccupiedSlots: false, TestContext.Current.CancellationToken);

    private MealScheduleConfig GivenSchedule(params string[] slots)
    {
        var schedule = MealScheduleConfig.Create(
            MealScheduleConfigId.New(), PersonId, [.. slots.Select((s, i) => (s, new TimeOnly(7 + i, 0)))], TestClock.UtcNow);
        _schedules.GetByPersonIdAsync(PersonId, Arg.Any<CancellationToken>()).Returns(schedule);
        return schedule;
    }

    private static void ShouldHaveError(ResolvedImport result, string path)
    {
        result.HasErrors.ShouldBeTrue();
        result.Issues.ShouldContain(i => i.Severity == "error" && i.Path == path);
    }

    private static ImportProductDto ProductDef(string name, decimal? calories = 100m, string? unit = "g")
        => new(name, calories, 1m, 1m, 1m, null, unit, null, null);

    private static ImportRecipeDto RecipeDef(string name, params (string Product, decimal Amount, string Unit)[] ingredients)
        => new(name, null, null, 1, null, [.. ingredients.Select(i => new ImportIngredientDto(i.Product, i.Amount, i.Unit))]);

    private static ImportScheduleDto Day(string date, params (string Type, string Recipe)[] meals)
        => new(date, [.. meals.Select(m => new ImportMealDto(m.Type, m.Recipe, 1m, null))]);

    private static Product ExistingProduct(string name, decimal? calories = 100m)
        => Product.Create(ProductId.New(), name, new NutritionPer100g(calories, 1m, 1m, 1m, null), "g", null, null, UserId, TestClock.UtcNow);

    private static Recipe ExistingRecipe(string name)
        => Recipe.Create(RecipeId.New(), name, null, null, 1, null, UserId, TestClock.UtcNow);
}
