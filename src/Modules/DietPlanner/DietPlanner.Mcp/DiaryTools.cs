namespace DietPlanner.Mcp;

using System.ComponentModel;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetNutritionSummary;
using Microsoft.AspNetCore.Authorization;
using ModelContextProtocol.Server;
using Shared.Abstractions.Cqrs;
using Shared.Infrastructure.Web;

/// <summary>
/// The caller's own meal diary over an explicit date range of at most 31 days, through the same
/// queries as REST. There is deliberately no argument to read another person's diary.
/// </summary>
[McpServerToolType]
[Authorize(Policy = DietPlannerMcp.ReadScope)]
internal sealed class DiaryTools
{
    public const int MaxDays = 31;

    [McpServerTool(Name = "get_meal_entries", ReadOnly = true, Idempotent = true, Destructive = false, OpenWorld = false)]
    [Description("Lists the caller's planned and eaten meals between two dates (inclusive, at most 31 days), ordered by date and slot. Use it to find occupied slots before planning. A meal without a recipeId is a snack: products eaten without a plan, listed in actualProducts. A Modified meal lists what was eaten instead in actualRecipeId and actualProducts; send those back to override_meal to keep them when changing that meal. It refuses a deleted product or recipe, and a recipe the caller can no longer see.")]
    public static async Task<IReadOnlyList<DiaryMealDto>> GetMealEntries(
        McpCaller caller,
        IQueryDispatcher dispatcher,
        [Description("First day, ISO yyyy-MM-dd.")] DateOnly from,
        [Description("Last day, ISO yyyy-MM-dd, at most 30 days after from.")] DateOnly to,
        CancellationToken ct = default)
    {
        EnsureRange(from, to);
        IReadOnlyList<MealEntryDto> meals = await dispatcher.SendAsync<GetMealEntriesQuery, IReadOnlyList<MealEntryDto>>(
            new GetMealEntriesQuery(caller.PersonId(), from, to, caller.AuthSubject()), ct);
        return [.. meals.OrderBy(m => m.Date).ThenBy(m => m.MealSlotSortOrder).Select(DiaryMealDto.From)];
    }

    [McpServerTool(Name = "get_nutrition_summary", ReadOnly = true, Idempotent = true, Destructive = false, OpenWorld = false)]
    [Description("Per-day calorie and macro totals of the meals the caller has eaten (Done or Modified) between two dates (inclusive, at most 31 days). Planned meals are not counted; get_meal_entries lists them with their values. Modified meals count what was actually eaten; unknown product values count as zero. Days with no eaten meal are omitted.")]
    public static async Task<IReadOnlyList<DailyNutritionDto>> GetNutritionSummary(
        McpCaller caller,
        IQueryDispatcher dispatcher,
        [Description("First day, ISO yyyy-MM-dd.")] DateOnly from,
        [Description("Last day, ISO yyyy-MM-dd, at most 30 days after from.")] DateOnly to,
        CancellationToken ct = default)
    {
        EnsureRange(from, to);
        return await dispatcher.SendAsync<GetNutritionSummaryQuery, IReadOnlyList<DailyNutritionDto>>(
            new GetNutritionSummaryQuery(caller.PersonId(), from, to), ct);
    }

    internal static void EnsureRange(DateOnly from, DateOnly to)
    {
        if (to < from)
            throw McpErrors.Failure("invalid", "to must not be before from.");
        if (to.DayNumber - from.DayNumber + 1 > MaxDays)
            throw McpErrors.Failure("invalid", $"The range covers {to.DayNumber - from.DayNumber + 1} days; at most {MaxDays} are allowed.");
    }
}
