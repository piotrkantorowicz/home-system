namespace DietPlanner.Api;

using System.Security.Claims;
using DietPlanner.Application.Queries.GetWeeklySummary;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Routing;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Endpoint for an on-demand weekly summary (<c>/api/v1/weekly-summary</c>).
/// </summary>
public static class WeeklySummaryEndpoints
{
    /// <summary>Maps the weekly summary query; requires an authenticated user.</summary>
    /// <param name="app">The host route builder.</param>
    /// <returns><paramref name="app"/> for chaining.</returns>
    public static IEndpointRouteBuilder MapWeeklySummaryEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/weekly-summary")
            .WithTags("WeeklySummary")
            .RequireAuthorization();

        group.MapGet("/", GetWeeklySummary)
            .WithName("GetWeeklySummary")
            .WithSummary("Get the weekly diet summary for the current user")
            .WithDescription("Returns aggregated nutrition and hydration statistics for the specified period. Returns zeros for periods with no data.");

        return app;
    }

    private static async Task<Results<Ok<WeeklySummaryDto>, ValidationProblem>> GetWeeklySummary(
        DateOnly weekStart,
        DateOnly weekEnd,
        ClaimsPrincipal user,
        IQueryDispatcher dispatcher,
        CancellationToken ct)
    {
        if (weekStart > weekEnd)
            return TypedResults.ValidationProblem(new Dictionary<string, string[]>
            {
                ["weekStart"] = ["'weekStart' must be on or before 'weekEnd'."]
            });

        var personId = GetPersonId(user);
        WeeklySummaryDto result = await dispatcher.SendAsync<GetWeeklySummaryQuery, WeeklySummaryDto>(
            new GetWeeklySummaryQuery(personId, weekStart, weekEnd), ct);
        return TypedResults.Ok(result);
    }

    private static Guid GetPersonId(ClaimsPrincipal user)
        => PersonalDataClaims.GetPersonId(user);
}
