namespace DietPlanner.Api;

using System.Security.Claims;
using DietPlanner.Application.Commands.UpdateDietReminderSettings;
using DietPlanner.Application.Queries.GetDietReminderSettings;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Routing;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Endpoints for the caller's notification preferences (<c>/api/v1/diet-reminder-settings</c>).
/// </summary>
public static class DietReminderSettingsEndpoints
{
    /// <summary>Maps the reminder-settings read and upsert operations; all require an authenticated user.</summary>
    /// <param name="app">The host route builder.</param>
    /// <returns><paramref name="app"/> for chaining.</returns>
    public static IEndpointRouteBuilder MapDietReminderSettingsEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/diet-reminder-settings")
            .WithTags("DietReminderSettings")
            .RequireAuthorization();

        group.MapGet("/", GetDietReminderSettings)
            .WithName("GetDietReminderSettings")
            .WithSummary("Get the current user's diet reminder settings")
            .WithDescription("Returns diet reminder settings for the current user. Returns 404 when no settings have been configured yet.");

        group.MapPut("/", UpdateDietReminderSettings)
            .WithName("UpdateDietReminderSettings")
            .WithSummary("Update the current user's diet reminder settings")
            .WithDescription("Creates or updates diet reminder settings for the current user. Times of day are local wall-clock values, read in the configured time zone.");

        return app;
    }

    private static async Task<Results<Ok<DietReminderSettingsDto>, NotFound>> GetDietReminderSettings(
        ClaimsPrincipal user,
        IQueryDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        DietReminderSettingsDto? result = await dispatcher.SendAsync<GetDietReminderSettingsQuery, DietReminderSettingsDto?>(
            new GetDietReminderSettingsQuery(personId), ct);
        return result is null ? TypedResults.NotFound() : TypedResults.Ok(result);
    }

    private static async Task<NoContent> UpdateDietReminderSettings(
        DietReminderSettingsRequest request,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var personId = GetPersonId(user);
        await dispatcher.SendAsync(
            new UpdateDietReminderSettingsCommand(
                personId,
                request.MealRemindersEnabled,
                request.MealReminderLeadTimeMinutes,
                request.MealMissedGraceMinutes,
                request.WaterRemindersEnabled,
                request.WaterReminderIntervalMinutes,
                request.WaterWindowStart,
                request.WaterWindowEnd,
                request.WeeklySummaryEnabled,
                request.WeeklySummaryDayOfWeek,
                request.WeeklySummaryTimeOfDay,
                request.GoalAlertsEnabled), ct);
        return TypedResults.NoContent();
    }

    private static Guid GetPersonId(ClaimsPrincipal user)
        => PersonalDataClaims.GetPersonId(user);
}

/// <summary>
/// Body of the reminder-settings upsert; every preference is sent, none is optional. Times of day are local.
/// </summary>
/// <param name="MealRemindersEnabled">Whether meal notifications fire.</param>
/// <param name="MealReminderLeadTimeMinutes">Minutes before the planned time to remind; positive.</param>
/// <param name="MealMissedGraceMinutes">Minutes after the planned time before a meal counts as missed; positive.</param>
/// <param name="WaterRemindersEnabled">Whether water reminders fire.</param>
/// <param name="WaterReminderIntervalMinutes">Minimum minutes between water reminders; positive.</param>
/// <param name="WaterWindowStart">Earliest local time of day a water reminder may fire.</param>
/// <param name="WaterWindowEnd">Latest local time of day a water reminder may fire; earlier than the start means the next day.</param>
/// <param name="WeeklySummaryEnabled">Whether the weekly summary is sent.</param>
/// <param name="WeeklySummaryDayOfWeek">Local weekday the summary is sent on.</param>
/// <param name="WeeklySummaryTimeOfDay">Local time of day the summary is sent at.</param>
/// <param name="GoalAlertsEnabled">Whether goal milestone notifications fire.</param>
public sealed record DietReminderSettingsRequest(
    bool MealRemindersEnabled,
    int MealReminderLeadTimeMinutes,
    int MealMissedGraceMinutes,
    bool WaterRemindersEnabled,
    int WaterReminderIntervalMinutes,
    TimeOnly WaterWindowStart,
    TimeOnly WaterWindowEnd,
    bool WeeklySummaryEnabled,
    DayOfWeek WeeklySummaryDayOfWeek,
    TimeOnly WeeklySummaryTimeOfDay,
    bool GoalAlertsEnabled);
