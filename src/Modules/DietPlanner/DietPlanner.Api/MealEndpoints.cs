namespace DietPlanner.Api;

using System.Security.Claims;
using DietPlanner.Application.Commands.BulkCompleteMealEntries;
using DietPlanner.Application.Commands.ClearShoppingChecks;
using DietPlanner.Application.Commands.CompleteMealEntry;
using DietPlanner.Application.Commands.CreateMealEntry;
using DietPlanner.Application.Commands.DeleteMealEntry;
using DietPlanner.Application.Commands.ExecuteImport;
using DietPlanner.Application.Commands.OverrideMealEntry;
using DietPlanner.Application.Commands.RecordSnack;
using DietPlanner.Application.Commands.ResetMealEntry;
using DietPlanner.Application.Commands.SetShoppingCheck;
using DietPlanner.Application.Commands.UpdateMealEntry;
using DietPlanner.Application.Commands.UpdateSnack;
using DietPlanner.Application.Commands.ValidateImport;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetNutritionSummary;
using DietPlanner.Application.Queries.GetShoppingList;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Endpoints for planned meals, their completion, nutrition summaries, the shopping list and bulk import (<c>/api/v1/meals</c>).
/// </summary>
public static class MealEndpoints
{
    /// <summary>Maps every meal-related operation; all require an authenticated user.</summary>
    /// <param name="app">The host route builder.</param>
    /// <returns><paramref name="app"/> for chaining.</returns>
    public static IEndpointRouteBuilder MapMealEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/meals")
            .WithTags("Meals")
            .RequireAuthorization();

        group.MapGet("/", GetMeals)
            .WithName("GetMeals")
            .WithSummary("Get meal entries for a date range")
            .WithDescription("Returns the meal entries of the current user, or of the household member given by `personId`, within the specified date range. Omit `from`/`to` to return all entries. 403 when `personId` is not a household member.");

        group.MapGet("/nutrition-summary", GetNutritionSummary)
            .WithName("GetNutritionSummary")
            .WithSummary("Get daily nutrition summary for a date range")
            .WithDescription("Aggregates eaten meals (Done or Modified) by day and returns total calories, protein, carbohydrates, fat, and fibre. Days with no eaten meal are omitted.");

        group.MapGet("/shopping-list", GetShoppingList)
            .WithName("GetShoppingList")
            .WithSummary("Get the household's aggregated shopping list for planned meals in a date range")
            .WithDescription("Aggregates the ingredients of every household member's meals still to be eaten (each recipe scaled by servings) across the date range into one row per product, in g, ml or piece. A product has more rows only when its density or weight per piece is needed to convert and not known. Falls back to the caller's own meals when they have no household. Meals already eaten, as planned or with an override, are left out.");

        group.MapPost("/", CreateMealEntry)
            .WithName("CreateMealEntry")
            .WithSummary("Add a meal entry")
            .WithDescription("Plans a recipe serving for the current user, or for the household member given by `personId` (Owner/Adult for anyone, Child for themselves, Guest never). `mealSlotId` must be a slot of that person's meal schedule. `servings` is a multiplier applied to the recipe's nutritional values. A retry with the same `clientRequestId` returns the original id.");

        group.MapPut("/{id:guid}", UpdateMealEntry)
            .WithName("UpdateMealEntry")
            .WithSummary("Update a meal entry")
            .WithDescription("Updates the date, meal slot, servings, and notes of an existing meal entry. Allowed for anyone who may plan meals for the entry's person. 422 for a snack.");

        group.MapPost("/snacks", RecordSnack)
            .WithName("RecordSnack")
            .WithSummary("Record a snack without a recipe")
            .WithDescription("Records one or more products eaten without a planned meal, for the current user or for the managed member given by `personId`. The date cannot be in the future. The entry counts as eaten at once, has no recipe, and is deleted with `DELETE /api/v1/meals/{id}`. A retry with the same `clientRequestId` returns the original id.");

        group.MapPut("/snacks/{id:guid}", UpdateSnack)
            .WithName("UpdateSnack")
            .WithSummary("Update a snack")
            .WithDescription("Replaces the day, slot, products, note and time of a snack; the date cannot be in the future. Its nutrition figures stay while the products stay the same. 422 for a meal planned with a recipe.");

        group.MapPut("/shopping-list/checks", SetShoppingCheck)
            .WithName("SetShoppingCheck")
            .WithSummary("Tick or untick one shopping-list row for the whole household")
            .WithDescription("A row is identified by the list's date range plus product and unit, so the same product in two units, or the same list over another range, is checked separately. Idempotent; allowed for anyone who may plan meals (not Guests).");

        group.MapDelete("/shopping-list/checks", ClearShoppingChecks)
            .WithName("ClearShoppingChecks")
            .WithSummary("Untick every row of one shopping-list date range")
            .WithDescription("Clears the household's checks for exactly this range; other ranges are untouched. Idempotent.");

        group.MapDelete("/{id:guid}", DeleteMealEntry)
            .WithName("DeleteMealEntry")
            .WithSummary("Delete a meal entry")
            .WithDescription("Permanently removes a meal entry. Allowed for anyone who may plan meals for the entry's person; a snack only for that person, or an adult for a managed member.");

        group.MapPatch("/{id:guid}/complete", CompleteMealEntry)
            .WithName("CompleteMealEntry")
            .WithSummary("Mark a meal entry as done")
            .WithDescription("Confirms the user ate the meal as planned. Idempotent on already-Done entries; rejected with 422 if the entry has been Modified — reset the override first.");

        group.MapPatch("/{id:guid}/override", OverrideMealEntry)
            .WithName("OverrideMealEntry")
            .WithSummary("Record what was actually eaten instead of the planned meal")
            .WithDescription("Replaces the meal's actual recipe and/or ad-hoc product list. Override must include either a recipe or at least one product.");

        group.MapPatch("/{id:guid}/reset", ResetMealEntry)
            .WithName("ResetMealEntry")
            .WithSummary("Revert a meal entry to its planned state")
            .WithDescription("Clears Done/Modified status and any override data. Idempotent on already-Planned entries; 422 for a snack, which was never planned — delete it instead.");

        group.MapPost("/bulk-complete", BulkCompleteMeals)
            .WithName("BulkCompleteMeals")
            .WithSummary("Mark all of the day's planned meals as done")
            .WithDescription("Marks every Planned entry of the current user, or of the managed member given by `personId`, on the supplied date as Done. Skips Done (idempotent) and Modified (intentional override). Returns the number of entries that transitioned.");

        group.MapPost("/validate", ValidateImport)
            .WithName("ValidateImport")
            .WithSummary("Validate import JSON (dry run)")
            .WithDescription("Validates the import JSON, resolves every product and recipe name against the caller's catalog and checks the meal schedule and already planned meals, without writing anything. Fallbacks the import would apply (default schedule, \"Other\" slot, appending to occupied slots) are reported as warnings.");

        group.MapPost("/import", ExecuteImport)
            .WithName("ExecuteImport")
            .WithSummary("Import meals from JSON")
            .WithDescription("Validates and imports meal entries from JSON in one commit: creates or reuses products and recipes by name and plans the meals, creating the default schedule or an \"Other\" slot when needed. Returns 400 and writes nothing when validation reports an error; nothing is skipped silently.");

        return app;
    }

    private static async Task<Ok<IReadOnlyList<MealEntryDto>>> GetMeals(
        [AsParameters] MealDateRangeParams @params,
        [FromQuery] Guid? personId,
        ClaimsPrincipal user,
        IQueryDispatcher dispatcher,
        CancellationToken ct)
    {
        IReadOnlyList<MealEntryDto> result = await dispatcher.SendAsync<GetMealEntriesQuery, IReadOnlyList<MealEntryDto>>(
            new GetMealEntriesQuery(GetPersonId(user), @params.From, @params.To, PersonalDataClaims.GetAuthSubject(user), personId), ct);
        return TypedResults.Ok(result);
    }

    private static async Task<Ok<IReadOnlyList<DailyNutritionDto>>> GetNutritionSummary(
        [AsParameters] MealDateRangeParams @params,
        ClaimsPrincipal user,
        IQueryDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        IReadOnlyList<DailyNutritionDto> result = await dispatcher.SendAsync<GetNutritionSummaryQuery, IReadOnlyList<DailyNutritionDto>>(
            new GetNutritionSummaryQuery(personId, @params.From, @params.To), ct);
        return TypedResults.Ok(result);
    }

    private static async Task<Ok<IReadOnlyList<ShoppingListItemDto>>> GetShoppingList(
        [AsParameters] MealDateRangeParams @params,
        ClaimsPrincipal user,
        IQueryDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        IReadOnlyList<ShoppingListItemDto> result = await dispatcher.SendAsync<GetShoppingListQuery, IReadOnlyList<ShoppingListItemDto>>(
            new GetShoppingListQuery(personId, @params.From, @params.To, PersonalDataClaims.GetAuthSubject(user)), ct);
        return TypedResults.Ok(result);
    }

    private static async Task<NoContent> SetShoppingCheck(
        SetShoppingCheckRequest request,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        await dispatcher.SendAsync(
            new SetShoppingCheckCommand(
                GetPersonId(user), PersonalDataClaims.GetAuthSubject(user),
                request.From, request.To, request.ProductId, request.Unit, request.IsChecked, request.Amount, request.EatenAmount), ct);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> ClearShoppingChecks(
        [AsParameters] MealDateRangeParams @params,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        await dispatcher.SendAsync(
            new ClearShoppingChecksCommand(GetPersonId(user), PersonalDataClaims.GetAuthSubject(user), @params.From, @params.To), ct);
        return TypedResults.NoContent();
    }

    private static async Task<Created<Guid>> CreateMealEntry(
        CreateMealEntryRequest request,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        var id = await dispatcher.SendAsync<CreateMealEntryCommand, Guid>(
            new CreateMealEntryCommand(
                personId, request.Date, request.MealSlotId, request.RecipeId,
                request.Servings, request.Notes, request.MealTime, request.SequenceOrder,
                PersonalDataClaims.GetAuthSubject(user), request.PersonId, request.ClientRequestId?.ToString()), ct);
        return TypedResults.Created($"/api/v1/meals/{id}", id);
    }

    private static async Task<NoContent> UpdateMealEntry(
        Guid id,
        UpdateMealEntryRequest request,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        await dispatcher.SendAsync(
            new UpdateMealEntryCommand(
                id, personId, request.Date, request.MealSlotId, request.RecipeId,
                request.Servings, request.Notes, request.MealTime, request.SequenceOrder,
                PersonalDataClaims.GetAuthSubject(user)), ct);
        return TypedResults.NoContent();
    }

    private static async Task<Created<Guid>> RecordSnack(
        RecordSnackRequest request,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        Guid id = await dispatcher.SendAsync<RecordSnackCommand, Guid>(
            new RecordSnackCommand(
                GetPersonId(user), request.Date, request.MealSlotId, ToInputs(request.Products),
                request.Notes, request.MealTime, PersonalDataClaims.GetAuthSubject(user), request.PersonId,
                request.ClientRequestId?.ToString()), ct);
        return TypedResults.Created($"/api/v1/meals/{id}", id);
    }

    private static async Task<NoContent> UpdateSnack(
        Guid id,
        UpdateSnackRequest request,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        await dispatcher.SendAsync(
            new UpdateSnackCommand(
                id, GetPersonId(user), request.Date, request.MealSlotId, ToInputs(request.Products),
                request.Notes, request.MealTime, PersonalDataClaims.GetAuthSubject(user)), ct);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> DeleteMealEntry(
        Guid id,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        await dispatcher.SendAsync(new DeleteMealEntryCommand(id, personId, PersonalDataClaims.GetAuthSubject(user)), ct);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> CompleteMealEntry(
        Guid id,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        await dispatcher.SendAsync(new CompleteMealEntryCommand(id, personId, PersonalDataClaims.GetAuthSubject(user)), ct);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> OverrideMealEntry(
        Guid id,
        OverrideMealEntryRequest request,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        await dispatcher.SendAsync(
            new OverrideMealEntryCommand(id, personId, request.ActualRecipeId, ToInputs(request.ActualProducts), PersonalDataClaims.GetAuthSubject(user)), ct);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> ResetMealEntry(
        Guid id,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        await dispatcher.SendAsync(new ResetMealEntryCommand(id, personId, PersonalDataClaims.GetAuthSubject(user)), ct);
        return TypedResults.NoContent();
    }

    private static async Task<Ok<BulkCompleteMealsResponse>> BulkCompleteMeals(
        BulkCompleteMealsRequest request,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        BulkCompleteResult result = await dispatcher.SendAsync<BulkCompleteMealEntriesCommand, BulkCompleteResult>(
            new BulkCompleteMealEntriesCommand(personId, request.Date, PersonalDataClaims.GetAuthSubject(user), request.PersonId), ct);
        return TypedResults.Ok(new BulkCompleteMealsResponse(result.Completed));
    }

    private static async Task<Ok<ValidationResultDto>> ValidateImport(
        ImportDto request,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        ValidationResultDto result = await dispatcher.SendAsync<ValidateImportCommand, ValidationResultDto>(
            new ValidateImportCommand(request, PersonalDataClaims.GetAuthSubject(user), personId), ct);
        return TypedResults.Ok(result);
    }

    private static async Task<Created<ImportResultDto>> ExecuteImport(
        ImportDto request,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        ImportResultDto result = await dispatcher.SendAsync<ExecuteImportCommand, ImportResultDto>(
            new ExecuteImportCommand(request, PersonalDataClaims.GetAuthSubject(user), personId), ct);
        return TypedResults.Created("/api/v1/meals", result);
    }

    private static List<ActualProductInput> ToInputs(IReadOnlyList<ActualProductRequest> products)
        => [.. products.Select(p => new ActualProductInput(p.ProductId, p.Amount, p.Unit))];

    private static Guid GetPersonId(ClaimsPrincipal user)
        => PersonalDataClaims.GetPersonId(user);
}

/// <summary>
/// Query-string date range shared by the meal list, nutrition summary and shopping list.
/// </summary>
/// <param name="From">First day to include, or omitted for no lower bound.</param>
/// <param name="To">Last day to include, or omitted for no upper bound.</param>
public sealed record MealDateRangeParams(
    [property: FromQuery] DateOnly? From,
    [property: FromQuery] DateOnly? To);

/// <summary>
/// Body of a shopping-list tick.
/// </summary>
/// <param name="From">First day of the list's range, or omitted for no lower bound; must match the list request.</param>
/// <param name="To">Last day of the list's range, or omitted for no upper bound; must match the list request.</param>
/// <param name="ProductId">The product of the row.</param>
/// <param name="Unit">The unit of the row.</param>
/// <param name="IsChecked"><see langword="true"/> to mark bought, <see langword="false"/> to clear it.</param>
/// <param name="Amount">The row's total amount when ticking; the row returns once more is needed. Omitted, the tick covers any amount.</param>
/// <param name="EatenAmount">The row's eaten amount when ticking, so that a tick sent later still covers the right meals.</param>
public sealed record SetShoppingCheckRequest(DateOnly? From, DateOnly? To, Guid ProductId, string Unit, bool IsChecked, decimal? Amount = null, decimal? EatenAmount = null);

/// <summary>
/// Body of meal entry creation.
/// </summary>
/// <param name="Date">Calendar day of the meal.</param>
/// <param name="MealSlotId">Slot of the planned-for person's meal schedule.</param>
/// <param name="RecipeId">Recipe to plan.</param>
/// <param name="Servings">Servings of the recipe; positive.</param>
/// <param name="Notes">Optional free-text note.</param>
/// <param name="MealTime">Optional time overriding the slot's default.</param>
/// <param name="SequenceOrder">Optional ordering among entries in the same slot.</param>
/// <param name="PersonId">Household member the meal is for; the caller when omitted.</param>
/// <param name="ClientRequestId">Optional idempotency key: reuse it when sending the same meal again, which then returns the id of the one already saved.</param>
public sealed record CreateMealEntryRequest(
    DateOnly Date,
    Guid MealSlotId,
    Guid RecipeId,
    decimal Servings,
    string? Notes,
    TimeOnly? MealTime,
    int? SequenceOrder,
    Guid? PersonId = null,
    Guid? ClientRequestId = null);

/// <summary>
/// Body of a new snack.
/// </summary>
/// <param name="Date">Calendar day the products were eaten.</param>
/// <param name="MealSlotId">Slot of the eating person's meal schedule.</param>
/// <param name="Products">Products eaten, in the order to keep; at least one.</param>
/// <param name="Notes">Optional free-text note.</param>
/// <param name="MealTime">Optional time overriding the slot's default.</param>
/// <param name="PersonId">Managed member who ate it; the caller when omitted.</param>
/// <param name="ClientRequestId">Optional idempotency key: reuse it when sending the same snack again, which then returns the id of the one already saved.</param>
public sealed record RecordSnackRequest(
    DateOnly Date,
    Guid MealSlotId,
    IReadOnlyList<ActualProductRequest> Products,
    string? Notes = null,
    TimeOnly? MealTime = null,
    Guid? PersonId = null,
    Guid? ClientRequestId = null);

/// <summary>
/// Body of a snack update; every field is replaced.
/// </summary>
/// <param name="Date">Calendar day the products were eaten.</param>
/// <param name="MealSlotId">Slot of the snack owner's meal schedule.</param>
/// <param name="Products">Every product eaten, in the order to keep; at least one.</param>
/// <param name="Notes">Optional free-text note.</param>
/// <param name="MealTime">Optional time overriding the slot's default.</param>
public sealed record UpdateSnackRequest(
    DateOnly Date,
    Guid MealSlotId,
    IReadOnlyList<ActualProductRequest> Products,
    string? Notes = null,
    TimeOnly? MealTime = null);

/// <summary>
/// Body of meal entry update; every field is replaced.
/// </summary>
/// <param name="Date">Calendar day of the meal.</param>
/// <param name="MealSlotId">Slot of the entry owner's meal schedule.</param>
/// <param name="RecipeId">Recipe to plan.</param>
/// <param name="Servings">Servings of the recipe; positive.</param>
/// <param name="Notes">Optional free-text note.</param>
/// <param name="MealTime">Optional time overriding the slot's default.</param>
/// <param name="SequenceOrder">Optional ordering among entries in the same slot.</param>
public sealed record UpdateMealEntryRequest(
    DateOnly Date,
    Guid MealSlotId,
    Guid RecipeId,
    decimal Servings,
    string? Notes,
    TimeOnly? MealTime,
    int? SequenceOrder);

/// <summary>
/// Body of a meal override: a replacement recipe, individual products, or both — not neither.
/// </summary>
/// <param name="ActualRecipeId">Recipe eaten instead of the planned one, or <see langword="null"/>.</param>
/// <param name="ActualProducts">Products eaten; may be empty when a recipe is given.</param>
public sealed record OverrideMealEntryRequest(
    Guid? ActualRecipeId,
    IReadOnlyList<ActualProductRequest> ActualProducts);

/// <summary>
/// A product actually eaten, in a meal override.
/// </summary>
/// <param name="ProductId">The product eaten.</param>
/// <param name="Amount">Quantity; positive.</param>
/// <param name="Unit">Unit of the amount.</param>
public sealed record ActualProductRequest(Guid ProductId, decimal Amount, string Unit);

/// <summary>
/// Body of bulk completion.
/// </summary>
/// <param name="Date">The day whose planned meals are marked done.</param>
/// <param name="PersonId">Managed member whose meals to complete; the caller when omitted.</param>
public sealed record BulkCompleteMealsRequest(DateOnly Date, Guid? PersonId = null);

/// <summary>
/// Result of bulk completion.
/// </summary>
/// <param name="Completed">How many entries changed from planned to done.</param>
public sealed record BulkCompleteMealsResponse(int Completed);
