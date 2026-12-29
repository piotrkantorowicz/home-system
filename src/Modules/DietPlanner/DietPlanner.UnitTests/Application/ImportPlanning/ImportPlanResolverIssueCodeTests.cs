namespace DietPlanner.UnitTests.Application.ImportPlanning;

using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using DietPlanner.Application.Commands.ValidateImport;
using DietPlanner.Application.ImportPlanning;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;

/// <summary>
/// Unit tests for the codes and values of <c>ImportPlanResolver</c>'s findings. Each line reads
/// <c>code values | message</c>: the UI writes its text from the first two, the assistant shows the message.
/// </summary>
public sealed class ImportPlanResolverIssueCodeTests
{
    private const string UserId = "user-1";
    private static readonly Guid PersonId = Guid.Parse("0199a1b2-0000-7000-8000-000000000001");
    private static readonly string LongName = new('x', 201);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private readonly IProductRepository _products = Substitute.For<IProductRepository>();
    private readonly IRecipeRepository _recipes = Substitute.For<IRecipeRepository>();
    private readonly IMealEntryRepository _meals = Substitute.For<IMealEntryRepository>();
    private readonly IMealScheduleConfigRepository _schedules = Substitute.For<IMealScheduleConfigRepository>();
    private readonly ImportPlanResolver _sut;

    /// <summary>Builds the system under test over an empty catalog and diary.</summary>
    public ImportPlanResolverIssueCodeTests()
    {
        GivenCatalog([], []);
        _meals.GetOccupiedSlotsAsync(PersonId, Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>()).Returns([]);
        _sut = new ImportPlanResolver(_products, _recipes, _meals, _schedules);
    }

    /// <summary>Findings about the products of the file.</summary>
    [Fact]
    public async Task ResolveAsync_ProductFindings_HaveCodesAndValues()
    {
        var import = new ImportDto(
        [
            ProductDef(""),
            ProductDef(LongName),
            ProductDef("Oats") with { FatPer100g = -1m, CaloriesPer100g = 901m, Unit = "handful", DensityGramsPerMl = 0m, GramPerPiece = 0m },
            ProductDef("Oats"),
            ProductDef("Egg") with { Unit = "piece" },
        ], [], []);

        var lines = await LinesAsync(import, strict: false);

        lines.ShouldBe(
        [
            "ProductNameMissing {} | Product name is required.",
            "ProductNameTooLong {\"max\":200} | Product name must not exceed 200 characters.",
            "ProductValueNegative {\"name\":\"Oats\",\"value\":-1,\"fields\":[\"fatPer100g\"]} | fatPer100g of 'Oats' is negative (-1).",
            "ProductValueTooHigh {\"name\":\"Oats\",\"value\":901,\"max\":900,\"fields\":[\"caloriesPer100g\"]} | caloriesPer100g of 'Oats' is above 900 (901).",
            "ProductUnitUnsupported {\"name\":\"Oats\",\"unit\":\"handful\"} | Unit 'handful' of 'Oats' is not supported.",
            "ProductValueNotPositive {\"name\":\"Oats\",\"fields\":[\"densityGramsPerMl\"]} | Density of 'Oats' must be positive.",
            "ProductValueNotPositive {\"name\":\"Oats\",\"fields\":[\"gramPerPiece\"]} | Grams per piece of 'Oats' must be positive.",
            "ProductRepeated {\"name\":\"Oats\"} | Product 'Oats' appears more than once. The last definition will be used.",
            "ProductPieceWeightMissing {\"name\":\"Egg\"} | 'Egg' is measured in pieces but has no weight per piece.",
        ]);
    }

    /// <summary>Findings about the recipes of the file.</summary>
    [Fact]
    public async Task ResolveAsync_RecipeFindings_HaveCodesAndValues()
    {
        var import = new ImportDto([ProductDef("Oats")],
        [
            RecipeDef(""),
            RecipeDef(LongName),
            RecipeDef("Porridge", Line("Oats")) with { Servings = 0, PrepTimeMinutes = -1 },
            RecipeDef("Porridge", Line("Oats")) with { Servings = 1_001 },
            RecipeDef("Air"),
        ], []);

        var lines = await LinesAsync(import, strict: false);

        lines.ShouldBe(
        [
            "RecipeNameMissing {} | Recipe name is required.",
            "RecipeNameTooLong {\"max\":200} | Recipe name must not exceed 200 characters.",
            "RecipeServingsNotPositive {\"name\":\"Porridge\"} | Servings of 'Porridge' must be positive.",
            "RecipePrepTimeNegative {\"name\":\"Porridge\"} | Preparation time of 'Porridge' must not be negative.",
            "RecipeServingsTooHigh {\"name\":\"Porridge\",\"max\":1000} | Servings of 'Porridge' must not exceed 1000.",
            "RecipeRepeated {\"name\":\"Porridge\"} | Recipe 'Porridge' appears more than once. The last definition will be used.",
            "RecipeWithoutIngredients {\"name\":\"Air\"} | Recipe 'Air' has no ingredients.",
        ]);
    }

    /// <summary>Findings about the ingredient lines of a recipe.</summary>
    [Fact]
    public async Task ResolveAsync_IngredientFindings_HaveCodesAndValues()
    {
        var import = new ImportDto([ProductDef("Oats"), ProductDef("Milk"), ProductDef("Salt")],
        [
            RecipeDef("Porridge",
                Line(""),
                Line("Oats", 0m),
                Line("Oats", 101m, "kg"),
                Line("Milk", null, ""),
                Line("Salt", 1m, "pinch"),
                Line("Ghost")),
        ], []);

        var lines = await LinesAsync(import, strict: false);

        lines.ShouldBe(
        [
            "IngredientNameMissing {\"recipe\":\"Porridge\",\"position\":1} | Ingredient 0 of recipe 'Porridge' has no product name.",
            "IngredientAmountNotPositive {\"name\":\"Oats\",\"recipe\":\"Porridge\"} | Amount of 'Oats' in 'Porridge' must be positive.",
            "IngredientAmountTooHigh {\"name\":\"Oats\",\"recipe\":\"Porridge\",\"unit\":\"kg\",\"max\":100} | Amount of 'Oats' in 'Porridge' must not exceed 100 kg.",
            "IngredientRepeated {\"name\":\"Oats\",\"recipe\":\"Porridge\"} | Recipe 'Porridge' lists 'Oats' more than once.",
            "IngredientAmountAssumed {\"name\":\"Milk\",\"recipe\":\"Porridge\",\"value\":100} | Amount of 'Milk' in 'Porridge' is missing; 100 will be assumed.",
            "IngredientUnitMissing {\"name\":\"Milk\",\"recipe\":\"Porridge\"} | Unit of 'Milk' in 'Porridge' is missing.",
            "IngredientUnitUnsupported {\"name\":\"Salt\",\"recipe\":\"Porridge\",\"unit\":\"pinch\"} | Unit 'pinch' of 'Salt' in 'Porridge' is not supported.",
            "ProductNotFound {\"name\":\"Ghost\"} | Product 'Ghost' is neither defined in the import nor in your catalog.",
        ]);
    }

    /// <summary>Findings about items that the catalog already has.</summary>
    [Fact]
    public async Task ResolveAsync_CatalogFindings_HaveCodesAndValues()
    {
        GivenCatalog(
            [ExistingProduct("Oats"), ExistingProduct("Butter"), ExistingProduct("Tofu"), ExistingProduct("TOFU"), ExistingProduct("Secret", Visibility.Private)],
            [ExistingRecipe("Porridge"), ExistingRecipe("Soup"), ExistingRecipe("SOUP")]);
        var import = new ImportDto(
            [ProductDef("Oats"), ProductDef("Butter") with { CaloriesPer100g = 700m, FatPer100g = 81m }],
            [
                RecipeDef("Porridge", Line("Oats")) with { Servings = 2 },
                RecipeDef("Stew", Line("Tofu"), Line("Secret")),
                RecipeDef("Soup"),
            ],
            []);

        var lines = await LinesAsync(import, strict: false);

        lines.ShouldBe(
        [
            "RecipeWithoutIngredients {\"name\":\"Soup\"} | Recipe 'Soup' has no ingredients.",
            "ProductReused {\"name\":\"Oats\"} | Product 'Oats' already exists and will be reused.",
            "ProductReusedUnchanged {\"name\":\"Butter\",\"fields\":[\"caloriesPer100g\",\"fatPer100g\"]} | Product 'Butter' already exists with a different caloriesPer100g, fatPer100g; the existing product will be reused unchanged.",
            "RecipeReusedUnchanged {\"name\":\"Porridge\",\"fields\":[\"servings\",\"ingredients\"]} | Recipe 'Porridge' already exists with a different servings, ingredients; the existing recipe will be reused unchanged.",
            "ProductAmbiguous {\"name\":\"Tofu\",\"value\":2} | Product 'Tofu' matches 2 items in your catalog; the oldest will be used.",
            "RecipePrivate {\"name\":\"Stew\"} | Recipe 'Stew' contains a private product, so it will be private too.",
            "RecipeAmbiguous {\"name\":\"Soup\",\"value\":2} | Recipe 'Soup' matches 2 items in your catalog; the oldest will be used.",
            "RecipeReused {\"name\":\"Soup\"} | Recipe 'Soup' already exists and will be reused.",
        ]);
    }

    /// <summary>Findings about the planned meals, in the forgiving mode of the import screen.</summary>
    [Fact]
    public async Task ResolveAsync_MealFindings_HaveCodesAndValues()
    {
        var schedule = GivenSchedule("Lunch", "S2", "S3", "S4", "S5", "S6", "S7", "S8");
        GivenCatalog([], [ExistingRecipe("Toast")]);
        _meals.GetOccupiedSlotsAsync(PersonId, Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .Returns([(new DateOnly(2026, 12, 22), schedule.Slots.Single(s => s.Name == "Lunch").Id)]);
        var import = new ImportDto([], [],
        [
            new ImportScheduleDto("22.12.2026", []),
            new ImportScheduleDto("2026-12-22",
            [
                new ImportMealDto("Lunch", "Toast", 0m, null),
                new ImportMealDto("S2", "Toast", 51m, null),
                new ImportMealDto("brunch", "Toast", 1m, null),
                new ImportMealDto("S3", "", 1m, null),
                new ImportMealDto("S4", "Phantom", 1m, null),
                new ImportMealDto("lunch", "Toast", 1m, null),
            ]),
        ]);

        var lines = await LinesAsync(import, strict: false);

        lines.ShouldBe(
        [
            "DateInvalid {\"name\":\"22.12.2026\"} | '22.12.2026' is not a valid date (expected YYYY-MM-DD).",
            "MealServingsNotPositive {\"date\":\"2026-12-22\"} | Servings of the meal on 2026-12-22 must be positive.",
            "MealServingsTooHigh {\"date\":\"2026-12-22\",\"max\":50} | Servings of the meal on 2026-12-22 must not exceed 50.",
            "MealTypeMovedToOther {\"name\":\"brunch\",\"date\":\"2026-12-22\",\"slots\":[\"Other\"]} | Meal type 'brunch' on 2026-12-22 does not match any of your meal slots; the meal will be placed in 'Other'.",
            "MealRecipeMissing {\"date\":\"2026-12-22\",\"position\":4} | Meal 3 on 2026-12-22 has no recipe name.",
            "RecipeNotFound {\"name\":\"Phantom\"} | Recipe 'Phantom' is neither defined in the import nor in your catalog.",
            "ScheduleFull {\"max\":8,\"slots\":[\"Other\"]} | Your schedule already has 8 slots, so no 'Other' slot can be added for unknown meal types.",
            "SlotOccupiedAddsMeal {\"name\":\"Lunch\",\"date\":\"2026-12-22\"} | Lunch on 2026-12-22 already has a planned meal; the imported meal will be added alongside it.",
        ]);
    }

    /// <summary>Without a schedule, the forgiving mode names the slots it will create.</summary>
    [Fact]
    public async Task ResolveAsync_NoSchedule_NamesTheSlotsItCreates()
    {
        GivenCatalog([], [ExistingRecipe("Toast")]);

        var lines = await LinesAsync(PlanOf("2026-12-22", "Lunch"), strict: false);

        lines.ShouldBe(
        [
            "ScheduleCreated {\"slots\":[\"Breakfast\",\"Lunch\",\"Snack\",\"Dinner\"]} | You have no meal schedule yet; a default one (Breakfast, Lunch, Snack, Dinner) will be created.",
        ]);
    }

    /// <summary>What strict mode rejects has codes of its own, because the sentence promises no fallback.</summary>
    [Fact]
    public async Task ResolveAsync_StrictFindings_HaveTheirOwnCodes()
    {
        GivenCatalog([], [ExistingRecipe("Toast")]);
        var import = new ImportDto([ProductDef("Oats")], [RecipeDef("Porridge", Line("Oats", null))],
        [
            new ImportScheduleDto("2026-12-01", [new ImportMealDto("brunch", "Toast", 1m, null)]),
            new ImportScheduleDto("2027-01-01", [new ImportMealDto("Lunch", "Toast", 1m, null)]),
        ]);

        var lines = await LinesAsync(import, strict: true);

        lines.ShouldBe(
        [
            "IngredientAmountMissing {\"name\":\"Oats\",\"recipe\":\"Porridge\"} | Amount of 'Oats' in 'Porridge' is missing.",
            "ScheduleMissing {} | You have no meal schedule yet.",
            "MealTypeUnknown {\"name\":\"brunch\",\"date\":\"2026-12-01\"} | Meal type 'brunch' on 2026-12-01 does not match any of your meal slots.",
            "ScheduleTooLong {\"max\":31} | The schedule spans 2026-12-01 to 2027-01-01; at most 31 days can be imported at once.",
        ]);
    }

    /// <summary>A slot that is taken in the diary, or twice in the file, is told apart when strict.</summary>
    [Fact]
    public async Task ResolveAsync_StrictSlotConflicts_HaveTheirOwnCodes()
    {
        var schedule = GivenSchedule("Lunch");
        GivenCatalog([], [ExistingRecipe("Toast")]);
        _meals.GetOccupiedSlotsAsync(PersonId, Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .Returns([(new DateOnly(2026, 12, 22), schedule.Slots.Single().Id)]);

        var lines = await LinesAsync(PlanOf("2026-12-22", "Lunch", "Lunch"), strict: true);

        lines.ShouldBe(
        [
            "SlotOccupied {\"name\":\"Lunch\",\"date\":\"2026-12-22\"} | Lunch on 2026-12-22 already has a planned meal.",
            "SlotPlannedTwice {\"name\":\"Lunch\",\"date\":\"2026-12-22\"} | Lunch on 2026-12-22 is planned more than once in this import.",
        ]);
    }

    /// <summary>The size limits of strict mode.</summary>
    [Fact]
    public async Task ResolveAsync_StrictSizeLimits_HaveCodesAndValues()
    {
        var products = Enumerable.Range(0, 251).Select(i => ProductDef($"P{i}")).ToList();
        var recipes = Enumerable.Range(0, 251).Select(i => RecipeDef($"R{i}")).ToList();
        var meals = Enumerable.Range(0, 251).Select(_ => new ImportMealDto("Lunch", "Toast", 1m, null)).ToList();
        var longRecipe = RecipeDef("Feast", [.. Enumerable.Range(0, 101).Select(i => Line($"P{i}"))]);

        var tooLarge = await LinesAsync(new ImportDto(products, recipes, [new ImportScheduleDto("2026-12-22", meals)]), strict: true);
        var tooManyIngredients = await LinesAsync(new ImportDto([.. products.Take(101)], [longRecipe], []), strict: true);

        tooLarge.ShouldBe(
        [
            "TooManyProducts {\"value\":251,\"max\":250} | The import has 251 products; at most 250 are allowed.",
            "TooManyRecipes {\"value\":251,\"max\":250} | The import has 251 recipes; at most 250 are allowed.",
            "TooManyMeals {\"value\":251,\"max\":250} | The import has 251 meals; at most 250 are allowed.",
        ]);
        tooManyIngredients.ShouldBe(
        [
            "TooManyIngredients {\"name\":\"Feast\",\"value\":101,\"max\":100} | Recipe 'Feast' has 101 ingredients; at most 100 are allowed.",
        ]);
    }

    /// <summary>A reused recipe turns ingredient errors into warnings, which keep their code and values.</summary>
    [Fact]
    public async Task ResolveAsync_IngredientOfReusedRecipe_KeepsItsCodeAsAWarning()
    {
        GivenCatalog([], [ExistingRecipe("Porridge")]);
        var import = new ImportDto([], [RecipeDef("Porridge", Line("Ghost"))], []);

        var result = await ResolveAsync(import, strict: false);

        var issue = result.Issues.Single(i => i.Code == "ProductNotFound");
        issue.Severity.ShouldBe("warning");
        issue.Values.Name.ShouldBe("Ghost");
    }

    private async Task<List<string>> LinesAsync(ImportDto import, bool strict)
        => [.. (await ResolveAsync(import, strict)).Issues.Select(i => $"{i.Code} {JsonSerializer.Serialize(i.Values, Json)} | {i.Message}")];

    private Task<ResolvedImport> ResolveAsync(ImportDto import, bool strict)
        => _sut.ResolveAsync(import, UserId, PersonId, strict, appendToOccupiedSlots: false, TestContext.Current.CancellationToken);

    private void GivenCatalog(IReadOnlyList<Product> products, IReadOnlyList<Recipe> recipes)
    {
        _products.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>()).Returns(products);
        _recipes.GetByNamesAsync(Arg.Any<IReadOnlyCollection<string>>(), UserId, Arg.Any<CancellationToken>()).Returns(recipes);
    }

    private MealScheduleConfig GivenSchedule(params string[] slots)
    {
        var schedule = MealScheduleConfig.Create(
            MealScheduleConfigId.New(), PersonId, [.. slots.Select((s, i) => (s, new TimeOnly(7 + i, 0)))], TestClock.UtcNow);
        _schedules.GetByPersonIdAsync(PersonId, Arg.Any<CancellationToken>()).Returns(schedule);
        return schedule;
    }

    private static ImportProductDto ProductDef(string name) => new(name, 100m, 1m, 1m, 1m, null, "g", null, null);

    private static ImportRecipeDto RecipeDef(string name, params ImportIngredientDto[] ingredients) => new(name, null, null, 1, null, ingredients);

    private static ImportIngredientDto Line(string product, decimal? amount = 10m, string unit = "g") => new(product, amount, unit);

    private static ImportDto PlanOf(string date, params string[] mealTypes)
        => new([], [], [new ImportScheduleDto(date, [.. mealTypes.Select(t => new ImportMealDto(t, "Toast", 1m, null))])]);

    private static Product ExistingProduct(string name, Visibility visibility = Visibility.Household)
        => Product.Create(ProductId.New(), name, new NutritionPer100g(100m, 1m, 1m, 1m, null), "g", null, null, UserId, TestClock.UtcNow, visibility);

    private static Recipe ExistingRecipe(string name) => Recipe.Create(RecipeId.New(), name, null, null, 1, null, UserId, TestClock.UtcNow);
}
