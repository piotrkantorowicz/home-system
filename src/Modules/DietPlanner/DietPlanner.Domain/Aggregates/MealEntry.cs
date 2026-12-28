namespace DietPlanner.Domain.Aggregates;

using DietPlanner.Domain.Entities;
using DietPlanner.Domain.Exceptions;
using DietPlanner.Domain.Services;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// One planned meal on a user's calendar: a recipe, a number of servings, a date and the meal slot
/// it belongs to. Completing it records what was actually eaten — either as planned
/// (<see cref="MarkDone"/>) or with substitutions (<see cref="ApplyOverride"/>), which drive the
/// day's real macro totals and the reminder / missed-meal notifications.
/// A snack (<see cref="RecordSnack"/>) has no recipe: it was never planned, only eaten, and always holds its products.
/// </summary>
public sealed class MealEntry : AggregateRoot<MealEntryId>
{
    /// <summary>Decimals kept for <see cref="Servings"/>.</summary>
    public const int ServingsDecimals = 2;

    private readonly List<MealEntryActualProduct> _actualProducts = [];

    private MealEntry() { }

    /// <summary>Plans a meal; it starts in <see cref="MealEntryStatus.Planned"/>.</summary>
    /// <param name="id">Identifier for the new entry.</param>
    /// <param name="personId">Person identifier of the owner; required.</param>
    /// <param name="date">Calendar day the meal is planned for.</param>
    /// <param name="mealSlotId">Slot from the user's meal schedule (breakfast, lunch, …).</param>
    /// <param name="recipeId">The recipe planned to be eaten.</param>
    /// <param name="servings">How many servings of the recipe.</param>
    /// <param name="notes">Optional free-text note.</param>
    /// <param name="mealTime">Optional time overriding the slot's default; reminders use it when set.</param>
    /// <param name="sequenceOrder">Optional ordering among entries in the same slot.</param>
    /// <exception cref="ArgumentException"><paramref name="personId"/> is empty.</exception>
    /// <exception cref="ArgumentNullException"><paramref name="mealSlotId"/> or <paramref name="recipeId"/> is null.</exception>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public static MealEntry Create(
        MealEntryId id,
        Guid personId,
        DateOnly date,
        MealSlotId mealSlotId,
        RecipeId recipeId,
        decimal servings,
        string? notes,
        TimeOnly? mealTime,
        int? sequenceOrder,
        DateTime now)
    {
        if (personId == Guid.Empty)
            throw new ArgumentException("PersonId is required.", nameof(personId));
        ArgumentNullException.ThrowIfNull(mealSlotId);
        ArgumentNullException.ThrowIfNull(recipeId);

        return new MealEntry
        {
            Id = id,
            PersonId = personId,
            Date = date,
            MealSlotId = mealSlotId,
            RecipeId = recipeId,
            Servings = StoredAmount.Round(servings, ServingsDecimals),
            Notes = notes,
            MealTime = mealTime,
            SequenceOrder = sequenceOrder,
            CreatedAt = now,
            Status = MealEntryStatus.Planned
        };
    }

    /// <summary>Records products eaten without a plan; the entry counts as eaten at once.</summary>
    /// <param name="id">Identifier for the new entry.</param>
    /// <param name="personId">Person identifier of the owner; required.</param>
    /// <param name="date">Calendar day the products were eaten.</param>
    /// <param name="mealSlotId">Slot from the user's meal schedule.</param>
    /// <param name="products">Products eaten (product, amount, unit), kept in this order; at least one.</param>
    /// <param name="notes">Optional free-text note.</param>
    /// <param name="mealTime">Optional time overriding the slot's default.</param>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    /// <exception cref="ArgumentException"><paramref name="personId"/> is empty.</exception>
    /// <exception cref="ArgumentNullException"><paramref name="mealSlotId"/> or <paramref name="products"/> is null.</exception>
    /// <exception cref="DietPlannerDomainException">The date is in the future by <see cref="IsFutureSnackDate"/>, there is no product, or a product line is invalid.</exception>
    public static MealEntry RecordSnack(
        MealEntryId id,
        Guid personId,
        DateOnly date,
        MealSlotId mealSlotId,
        IReadOnlyList<(ProductId ProductId, decimal Amount, string Unit)> products,
        string? notes,
        TimeOnly? mealTime,
        DateTime now)
    {
        if (personId == Guid.Empty)
            throw new ArgumentException("PersonId is required.", nameof(personId));
        ArgumentNullException.ThrowIfNull(mealSlotId);
        EnsureNotFutureSnack(date, now);

        var snack = new MealEntry
        {
            Id = id,
            PersonId = personId,
            Date = date,
            MealSlotId = mealSlotId,
            Notes = notes,
            MealTime = mealTime,
            CreatedAt = now,
        };
        snack.ApplyOverride(null, products);
        return snack;
    }

    /// <summary>Person identifier of the owner.</summary>
    public Guid PersonId { get; private set; }
    /// <summary>Calendar day the meal is planned for.</summary>
    public DateOnly Date { get; private set; }
    /// <summary>Slot from the user's meal schedule.</summary>
    public MealSlotId MealSlotId { get; private set; } = default!;
    /// <summary>The recipe as planned, or <see langword="null"/> for a snack; see <see cref="ActualRecipeId"/> for what was eaten instead.</summary>
    public RecipeId? RecipeId { get; private set; }
    /// <summary>Whether the entry is a snack: products eaten without a planned recipe.</summary>
    public bool IsSnack => RecipeId is null;
    /// <summary>Servings of the planned recipe; without meaning for a snack.</summary>
    public decimal Servings { get; private set; } = 1m;
    /// <summary>Optional free-text note.</summary>
    public string? Notes { get; private set; }
    /// <summary>Time overriding the slot's default; <see langword="null"/> means the slot time applies.</summary>
    public TimeOnly? MealTime { get; private set; }
    /// <summary>Ordering among entries in the same slot; <see langword="null"/> sorts last.</summary>
    public int? SequenceOrder { get; private set; }
    /// <summary>Creation time, UTC.</summary>
    public DateTime CreatedAt { get; private set; }

    /// <summary>Where the entry is in its lifecycle.</summary>
    public MealEntryStatus Status { get; private set; }
    /// <summary>Replacement recipe recorded by <see cref="ApplyOverride"/>, if any.</summary>
    public RecipeId? ActualRecipeId { get; private set; }
    /// <summary>Products actually eaten, recorded by <see cref="ApplyOverride"/>; empty unless the entry is <see cref="MealEntryStatus.Modified"/>.</summary>
    public IReadOnlyCollection<MealEntryActualProduct> ActualProducts => _actualProducts.AsReadOnly();

    /// <summary>
    /// Unrounded figures kept from when the meal was eaten, so later product and recipe edits do not change them.
    /// <see langword="null"/> while planned, and until <see cref="KeepEatenNutrition"/> is called after a change to what was eaten.
    /// </summary>
    public NutritionInfo? EatenNutrition { get; private set; }

    /// <summary>
    /// The part of <see cref="EatenNutrition"/> that comes from <see cref="ActualProducts"/>; the rest comes from the recipe.
    /// <see langword="null"/> without kept figures, and on meals whose figures were kept before this part was stored.
    /// </summary>
    public NutritionInfo? EatenProductsNutrition { get; private set; }

    /// <summary>Whether the meal was eaten, as planned or with an override.</summary>
    public bool IsEaten => Status != MealEntryStatus.Planned;

    /// <summary>
    /// Re-plans the entry; does not touch completion state. Kept figures follow the edit: the recipe part
    /// scales with the servings and the products part stays. They are dropped when that cannot give the new figure
    /// (another recipe, or an override whose products part was not stored).
    /// </summary>
    /// <param name="date">New calendar day.</param>
    /// <param name="mealSlotId">New slot.</param>
    /// <param name="recipeId">New planned recipe.</param>
    /// <param name="servings">New number of servings.</param>
    /// <param name="notes">New note, or <see langword="null"/> to clear it.</param>
    /// <param name="mealTime">New time override, or <see langword="null"/> to fall back to the slot time.</param>
    /// <param name="sequenceOrder">New ordering, or <see langword="null"/>.</param>
    /// <exception cref="ArgumentNullException"><paramref name="mealSlotId"/> or <paramref name="recipeId"/> is null.</exception>
    /// <exception cref="DietPlannerDomainException">The entry is a snack; use <see cref="UpdateSnack"/>.</exception>
    public void Update(
        DateOnly date,
        MealSlotId mealSlotId,
        RecipeId recipeId,
        decimal servings,
        string? notes,
        TimeOnly? mealTime,
        int? sequenceOrder)
    {
        ArgumentNullException.ThrowIfNull(mealSlotId);
        ArgumentNullException.ThrowIfNull(recipeId);
        if (IsSnack)
            throw new DietPlannerDomainException("A snack has no planned recipe. Change its products instead.");

        servings = StoredAmount.Round(servings, ServingsDecimals);
        bool recipeChanged = Status == MealEntryStatus.Done && recipeId != RecipeId;
        bool servingsChanged = servings != Servings && (Status == MealEntryStatus.Done || ActualRecipeId is not null);
        if (recipeChanged)
            DropEatenNutrition();
        else if (servingsChanged)
            ScaleEatenRecipe(servings);

        Date = date;
        MealSlotId = mealSlotId;
        RecipeId = recipeId;
        Servings = servings;
        Notes = notes;
        MealTime = mealTime;
        SequenceOrder = sequenceOrder;
    }

    /// <summary>Whether <paramref name="date"/> is too late for a snack recorded at <paramref name="now"/>: it is already eaten.</summary>
    /// <param name="date">The day of the snack, in the caller's calendar.</param>
    /// <param name="now">Current time, UTC.</param>
    public static bool IsFutureSnackDate(DateOnly date, DateTime now)
        // In the zone furthest ahead, today is at most one day after the UTC day.
        => date > DateOnly.FromDateTime(now).AddDays(1);

    /// <summary>Changes a snack. Its kept figures stay while it holds the same products.</summary>
    /// <param name="date">New calendar day.</param>
    /// <param name="mealSlotId">New slot.</param>
    /// <param name="products">Every product eaten (product, amount, unit), kept in this order; at least one.</param>
    /// <param name="notes">New note, or <see langword="null"/> to clear it.</param>
    /// <param name="mealTime">New time override, or <see langword="null"/> to fall back to the slot time.</param>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    /// <exception cref="ArgumentNullException"><paramref name="mealSlotId"/> or <paramref name="products"/> is null.</exception>
    /// <exception cref="DietPlannerDomainException">The entry is a planned meal, the date is in the future by <see cref="IsFutureSnackDate"/>, there is no product, or a product line is invalid.</exception>
    public void UpdateSnack(
        DateOnly date,
        MealSlotId mealSlotId,
        IReadOnlyList<(ProductId ProductId, decimal Amount, string Unit)> products,
        string? notes,
        TimeOnly? mealTime,
        DateTime now)
    {
        ArgumentNullException.ThrowIfNull(mealSlotId);
        if (!IsSnack)
            throw new DietPlannerDomainException("This meal was planned with a recipe, so it is not a snack.");
        EnsureNotFutureSnack(date, now);

        ApplyOverride(null, products);
        Date = date;
        MealSlotId = mealSlotId;
        Notes = notes;
        MealTime = mealTime;
    }

    /// <summary>Records that the meal was eaten exactly as planned. Repeating it keeps the figures of the first time.</summary>
    /// <exception cref="DietPlannerDomainException">The entry is a snack, or has an override; call <see cref="Reset"/> first.</exception>
    public void MarkDone()
    {
        if (IsSnack)
            throw new DietPlannerDomainException("A snack was not planned; it already counts as eaten.");

        if (Status == MealEntryStatus.Modified)
            throw new DietPlannerDomainException(
                "Cannot mark a modified meal as done. Reset the override first.");

        if (Status != MealEntryStatus.Done)
            DropEatenNutrition();

        Status = MealEntryStatus.Done;
    }

    /// <summary>Keeps the figures of what was eaten.</summary>
    /// <param name="recipe">Unrounded figures of the recipe, for the servings eaten.</param>
    /// <param name="products">Unrounded figures of <see cref="ActualProducts"/>.</param>
    /// <exception cref="ArgumentNullException"><paramref name="recipe"/> or <paramref name="products"/> is null.</exception>
    /// <exception cref="DietPlannerDomainException">The meal is still planned.</exception>
    public void KeepEatenNutrition(NutritionInfo recipe, NutritionInfo products)
    {
        ArgumentNullException.ThrowIfNull(recipe);
        ArgumentNullException.ThrowIfNull(products);

        if (!IsEaten)
            throw new DietPlannerDomainException("Only an eaten meal keeps its nutrition figures.");

        EatenNutrition = recipe.Add(products);
        EatenProductsNutrition = products;
    }

    /// <summary>
    /// Records that something other than the plan was eaten and moves the entry to
    /// <see cref="MealEntryStatus.Modified"/>. Replaces any previous override. The kept figures stay when the same recipe
    /// and products are recorded again, also in another order.
    /// </summary>
    /// <param name="actualRecipeId">Recipe eaten instead of the planned one, or <see langword="null"/>.</param>
    /// <param name="actualProducts">Individual products eaten (product, amount, unit), kept in this order; may be empty when a recipe is given.</param>
    /// <exception cref="ArgumentNullException"><paramref name="actualProducts"/> is null.</exception>
    /// <exception cref="DietPlannerDomainException">Neither a recipe nor any product was supplied, a product line is invalid, or a snack gets a recipe.</exception>
    public void ApplyOverride(
        RecipeId? actualRecipeId,
        IReadOnlyList<(ProductId ProductId, decimal Amount, string Unit)> actualProducts)
    {
        ArgumentNullException.ThrowIfNull(actualProducts);

        if (actualRecipeId is null && actualProducts.Count == 0)
            throw new DietPlannerDomainException(
                "Override must include either a replacement recipe or at least one product.");
        if (IsSnack && actualRecipeId is not null)
            throw new DietPlannerDomainException("A snack holds products only. Plan a meal to record a recipe.");

        List<MealEntryActualProduct> eaten = [.. actualProducts.Select((p, position) =>
            MealEntryActualProduct.Create(MealEntryActualProductId.New(), p.ProductId, p.Amount, p.Unit, position))];
        bool sameContent = Status == MealEntryStatus.Modified && ActualRecipeId == actualRecipeId
            && Content(eaten).Order().SequenceEqual(Content(_actualProducts).Order());
        if (sameContent && Content(eaten).SequenceEqual(Content(_actualProducts.OrderBy(p => p.Position).ThenBy(p => p.Id.Value))))
            return;

        ActualRecipeId = actualRecipeId;
        _actualProducts.Clear();
        _actualProducts.AddRange(eaten);
        if (!sameContent)
            DropEatenNutrition();
        Status = MealEntryStatus.Modified;
    }

    /// <summary>Discards completion data and returns the entry to <see cref="MealEntryStatus.Planned"/>.</summary>
    /// <exception cref="DietPlannerDomainException">The entry is a snack: without its products nothing would be left.</exception>
    public void Reset()
    {
        if (IsSnack)
            throw new DietPlannerDomainException("A snack was not planned, so it cannot go back to planned. Delete it instead.");

        ActualRecipeId = null;
        _actualProducts.Clear();
        DropEatenNutrition();
        Status = MealEntryStatus.Planned;
    }

    private void DropEatenNutrition()
    {
        EatenNutrition = null;
        EatenProductsNutrition = null;
    }

    private void ScaleEatenRecipe(decimal newServings)
    {
        NutritionInfo? products = _actualProducts.Count == 0 ? NutritionInfo.Zero : EatenProductsNutrition;
        if (EatenNutrition is null || products is null || Servings == 0)
        {
            DropEatenNutrition();
            return;
        }

        EatenNutrition = EatenNutrition.Subtract(products).Scale(newServings / Servings).Add(products);
    }

    // Old lines may hold an alias of the unit.
    private static IEnumerable<(Guid, decimal, string)> Content(IEnumerable<MealEntryActualProduct> lines)
        => lines.Select(l => (l.ProductId.Value, l.Amount, UnitConverter.Canonical(l.Unit)));

    private static void EnsureNotFutureSnack(DateOnly date, DateTime now)
    {
        if (IsFutureSnackDate(date, now))
            throw new DietPlannerDomainException("A snack is already eaten, so its date cannot be in the future.");
    }
}
