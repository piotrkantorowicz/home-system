namespace Budget.Api;

using System.Security.Claims;
using Budget.Application.Commands.CreateIncome;
using Budget.Application.Commands.UpdateIncome;
using Budget.Application.Commands.VoidIncome;
using Budget.Application.Common;
using Budget.Application.Queries.GetIncome;
using Budget.Application.Queries.ListIncomes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Shared.Abstractions.Cqrs;

internal static class IncomeEndpoints
{
    internal static IEndpointRouteBuilder MapIncomeEndpointsGroup(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/budget/incomes")
            .RequireAuthorization()
            .WithTags("Budget");

        group.MapGet("/", List)
            .WithName("ListBudgetIncomes")
            .WithSummary("Page shared income, or one person's private income, with the exact total over the whole filter");
        group.MapGet("/{id:guid}", Get)
            .WithName("GetBudgetIncome")
            .WithSummary("Get one visible income with its history");
        group.MapPost("/", Create)
            .WithName("CreateBudgetIncome")
            .WithSummary("Record income, private unless shared is chosen; a retry with the same clientRequestId returns the original result");
        group.MapPut("/{id:guid}", Update)
            .WithName("UpdateBudgetIncome")
            .WithSummary("Correct income with a reason and expected revision; private or shared cannot change");
        group.MapPost("/{id:guid}/void", Void)
            .WithName("VoidBudgetIncome")
            .WithSummary("Void income with a reason and expected revision; repeating adds no revision");

        return app;
    }

    private static async Task<Ok<IncomeListDto>> List(
        ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct,
        [FromQuery] string scope = "", [FromQuery] Guid? ownerPersonId = null, [FromQuery] DateOnly? from = null, [FromQuery] DateOnly? to = null,
        [FromQuery] bool includeVoided = false, [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => TypedResults.Ok(await dispatcher.SendAsync<ListIncomesQuery, IncomeListDto>(
            new ListIncomesQuery(BudgetEndpoints.Sub(user), scope, ownerPersonId, from, to, includeVoided, page, pageSize), ct));

    private static async Task<Ok<IncomeDto>> Get(Guid id, ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<GetIncomeQuery, IncomeDto>(new GetIncomeQuery(BudgetEndpoints.Sub(user), id), ct));

    private static async Task<Results<Created<IncomeMutationResult>, Ok<IncomeMutationResult>>> Create(
        CreateIncomeRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        var result = await dispatcher.SendAsync<CreateIncomeCommand, IncomeMutationResult>(
            new CreateIncomeCommand(
                BudgetEndpoints.Sub(user), request.ClientRequestId, request.Amount, request.ReceivedOn, request.Source, request.Note,
                request.Visibility, request.OwnerPersonId), ct);

        return result.Created
            ? TypedResults.Created($"/api/budget/incomes/{result.IncomeId}", result)
            : TypedResults.Ok(result);
    }

    private static async Task<Ok<IncomeMutationResult>> Update(
        Guid id, UpdateIncomeRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<UpdateIncomeCommand, IncomeMutationResult>(
            new UpdateIncomeCommand(
                BudgetEndpoints.Sub(user), id, request.ClientRequestId, request.ExpectedRevision, request.Reason, request.Amount,
                request.ReceivedOn, request.Source, request.Note), ct));

    private static async Task<Ok<IncomeMutationResult>> Void(
        Guid id, VoidIncomeRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<VoidIncomeCommand, IncomeMutationResult>(
            new VoidIncomeCommand(BudgetEndpoints.Sub(user), id, request.ClientRequestId, request.ExpectedRevision, request.Reason), ct));
}
