namespace Budget.Api;

using System.Security.Claims;
using Budget.Application.Commands.CopyPreviousMonthPlan;
using Budget.Application.Commands.SaveMonthlyPlan;
using Budget.Application.Common;
using Budget.Application.Queries.GetMonthlyPlan;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Shared.Abstractions.Cqrs;

internal static class PlanEndpoints
{
    internal static IEndpointRouteBuilder MapPlanEndpointsGroup(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/budget/plans")
            .RequireAuthorization()
            .WithTags("Budget");

        group.MapGet("/{month}", Get)
            .WithName("GetBudgetPlan")
            .WithSummary("A month's plan by category with what was spent and what is left, for the shared or a personal scope");
        group.MapPut("/{month}", Save)
            .WithName("SaveBudgetPlan")
            .WithSummary("Save a month's whole plan (expected revision when it exists); what is left out is not planned");
        group.MapPost("/{month}/copy-previous", CopyPrevious)
            .WithName("CopyPreviousBudgetPlan")
            .WithSummary("Fill in what a month's plan leaves empty with the month before; nothing that is set changes");

        return app;
    }

    private static async Task<Ok<MonthlyPlanDto>> Get(
        string month, ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct,
        [FromQuery] string scope = "", [FromQuery] Guid? ownerPersonId = null)
        => TypedResults.Ok(await dispatcher.SendAsync<GetMonthlyPlanQuery, MonthlyPlanDto>(
            new GetMonthlyPlanQuery(BudgetEndpoints.Sub(user), month, scope, ownerPersonId), ct));

    private static async Task<Ok<MonthlyPlanResult>> Save(
        string month, SavePlanRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<SaveMonthlyPlanCommand, MonthlyPlanResult>(
            new SaveMonthlyPlanCommand(
                BudgetEndpoints.Sub(user), month, request.Scope, request.OwnerPersonId, request.ExpectedRevision, request.ExpectedIncome,
                request.ExpectedContributions, request.ToSharedCosts, request.Categories), ct));

    private static async Task<Ok<MonthlyPlanResult>> CopyPrevious(
        string month, CopyPlanRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<CopyPreviousMonthPlanCommand, MonthlyPlanResult>(
            new CopyPreviousMonthPlanCommand(BudgetEndpoints.Sub(user), month, request.Scope, request.OwnerPersonId), ct));
}
