namespace Budget.Api;

using System.Security.Claims;
using Budget.Application.Commands.RecordRefund;
using Budget.Application.Commands.VoidRefund;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Routing;
using Shared.Abstractions.Cqrs;

/// <summary>Refunds of an expense. They are read with the expense.</summary>
internal static class RefundEndpoints
{
    internal static IEndpointRouteBuilder MapRefundEndpointsGroup(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/budget/expenses/{id:guid}/refunds")
            .RequireAuthorization()
            .WithTags("Budget");

        group.MapPost("/", Record)
            .WithName("RecordBudgetRefund")
            .WithSummary("Record money that came back for an expense; a retry with the same clientRequestId returns the original result");
        group.MapPost("/{refundId:guid}/void", VoidRefund)
            .WithName("VoidBudgetRefund")
            .WithSummary("Void a refund with a reason and expected revision; repeating is a no-op");

        return app;
    }

    private static async Task<Results<Created<RefundMutationResult>, Ok<RefundMutationResult>>> Record(
        Guid id, RecordRefundRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        var result = await dispatcher.SendAsync<RecordRefundCommand, RefundMutationResult>(
            new RecordRefundCommand(
                BudgetEndpoints.Sub(user), id, request.ClientRequestId, request.ExpectedRevision, request.Amount, request.ReceivedOn, request.Note,
                request.Lines), ct);

        return result.Created ? TypedResults.Created($"/api/budget/expenses/{id}", result) : TypedResults.Ok(result);
    }

    private static async Task<Ok<RefundMutationResult>> VoidRefund(
        Guid id, Guid refundId, VoidRefundRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<VoidRefundCommand, RefundMutationResult>(
            new VoidRefundCommand(BudgetEndpoints.Sub(user), id, refundId, request.ExpectedRevision, request.Reason), ct));
}
