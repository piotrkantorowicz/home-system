namespace Budget.Api;

using System.Security.Claims;
using Budget.Application.Commands.ConfirmRecurringEntry;
using Budget.Application.Commands.CreateExpense;
using Budget.Application.Commands.CreateRecurringExpense;
using Budget.Application.Commands.EndRecurringExpense;
using Budget.Application.Commands.PauseRecurringExpense;
using Budget.Application.Commands.ResumeRecurringExpense;
using Budget.Application.Commands.SkipRecurringEntry;
using Budget.Application.Commands.UpdateRecurringExpense;
using Budget.Application.Common;
using Budget.Application.Queries.ListRecurringEntries;
using Budget.Application.Queries.ListRecurringExpenses;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Shared.Abstractions.Cqrs;

/// <summary>Recurring expenses and their entries.</summary>
internal static class RecurringExpenseEndpoints
{
    internal static IEndpointRouteBuilder MapRecurringExpenseEndpointsGroup(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/budget/recurring-expenses")
            .RequireAuthorization()
            .WithTags("Budget");

        group.MapGet("/", List)
            .WithName("ListRecurringExpenses")
            .WithSummary("All recurring expenses in the shared envelopes, or in one person's, paused and ended ones included");
        group.MapPost("/", Create)
            .WithName("CreateRecurringExpense")
            .WithSummary("Add a recurring expense; nothing is recorded before an entry is confirmed");
        group.MapPut("/{id:guid}", Update)
            .WithName("UpdateRecurringExpense")
            .WithSummary("Change what all undecided entries propose; interval and first date cannot change");
        group.MapPost("/{id:guid}/pause", Pause)
            .WithName("PauseRecurringExpense")
            .WithSummary("Stop new entries; those that were due already stay");
        group.MapPost("/{id:guid}/resume", Resume)
            .WithName("ResumeRecurringExpense")
            .WithSummary("Let entries fall due again; dates that passed during the pause are skipped");
        group.MapPost("/{id:guid}/end", End)
            .WithName("EndRecurringExpense")
            .WithSummary("Set the last possible date; undecided entries up to it stay");
        group.MapGet("/entries", ListEntries)
            .WithName("ListRecurringEntries")
            .WithSummary("The entries of one month, and the undecided ones of the months before");
        group.MapPost("/{id:guid}/entries/{dueOn}/confirm", Confirm)
            .WithName("ConfirmRecurringEntry")
            .WithSummary("Record an entry as an expense, with other values for this time if sent; a retry with the same clientRequestId returns the same expense");
        group.MapPost("/{id:guid}/entries/{dueOn}/skip", Skip)
            .WithName("SkipRecurringEntry")
            .WithSummary("Leave an entry out; repeating it changes nothing");

        return app;
    }

    private static async Task<Ok<IReadOnlyList<RecurringExpenseDto>>> List(
        ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct, [FromQuery] string scope = "", [FromQuery] Guid? ownerPersonId = null)
        => TypedResults.Ok(await dispatcher.SendAsync<ListRecurringExpensesQuery, IReadOnlyList<RecurringExpenseDto>>(
            new ListRecurringExpensesQuery(BudgetEndpoints.Sub(user), scope, ownerPersonId), ct));

    private static async Task<Ok<IReadOnlyList<RecurringEntryDto>>> ListEntries(
        ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct,
        [FromQuery] string scope = "", [FromQuery] Guid? ownerPersonId = null, [FromQuery] string month = "")
        => TypedResults.Ok(await dispatcher.SendAsync<ListRecurringEntriesQuery, IReadOnlyList<RecurringEntryDto>>(
            new ListRecurringEntriesQuery(BudgetEndpoints.Sub(user), scope, ownerPersonId, month), ct));

    private static async Task<Results<Created<RecurringExpenseDto>, Ok<RecurringExpenseDto>>> Create(
        CreateRecurringExpenseRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        var terms = new RecurringTermsInput(
            request.AccountId, request.Amount, request.Category, request.FundingSource, request.PaidByPersonId, request.ParticipantIds,
            request.Description, request.Merchant);
        var result = await dispatcher.SendAsync<CreateRecurringExpenseCommand, CreateRecurringExpenseResult>(
            new CreateRecurringExpenseCommand(
                BudgetEndpoints.Sub(user), request.ClientRequestId, terms, request.Interval, request.StartsOn, request.EndsOn), ct);

        return result.Created ? TypedResults.Created((string?)null, result.Recurring) : TypedResults.Ok(result.Recurring);
    }

    private static async Task<Ok<RecurringExpenseDto>> Update(
        Guid id, UpdateRecurringExpenseRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        var terms = new RecurringTermsInput(
            request.AccountId, request.Amount, request.Category, request.FundingSource, request.PaidByPersonId, request.ParticipantIds,
            request.Description, request.Merchant);
        return TypedResults.Ok(await dispatcher.SendAsync<UpdateRecurringExpenseCommand, RecurringExpenseDto>(
            new UpdateRecurringExpenseCommand(BudgetEndpoints.Sub(user), id, request.ExpectedRevision, terms, request.EndsOn), ct));
    }

    private static async Task<Ok<RecurringExpenseDto>> Pause(
        Guid id, PauseRecurringExpenseRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<PauseRecurringExpenseCommand, RecurringExpenseDto>(
            new PauseRecurringExpenseCommand(BudgetEndpoints.Sub(user), id, request.ExpectedRevision, request.Today), ct));

    private static async Task<Ok<RecurringExpenseDto>> Resume(
        Guid id, PauseRecurringExpenseRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<ResumeRecurringExpenseCommand, RecurringExpenseDto>(
            new ResumeRecurringExpenseCommand(BudgetEndpoints.Sub(user), id, request.ExpectedRevision, request.Today), ct));

    private static async Task<Ok<RecurringExpenseDto>> End(
        Guid id, EndRecurringExpenseRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<EndRecurringExpenseCommand, RecurringExpenseDto>(
            new EndRecurringExpenseCommand(BudgetEndpoints.Sub(user), id, request.ExpectedRevision, request.EndsOn), ct));

    private static async Task<Results<Created<ExpenseMutationResult>, Ok<ExpenseMutationResult>>> Confirm(
        Guid id, DateOnly dueOn, ConfirmRecurringEntryRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        var result = await dispatcher.SendAsync<ConfirmRecurringEntryCommand, ExpenseMutationResult>(
            new ConfirmRecurringEntryCommand(
                BudgetEndpoints.Sub(user), id, dueOn, request.ClientRequestId, request.AccountId, request.Amount, request.OccurredOn, request.Category,
                request.FundingSource, request.PaidByPersonId, request.ParticipantIds, request.Description, request.Merchant), ct);

        return result.Created
            ? TypedResults.Created($"/api/budget/expenses/{result.ExpenseId}", result)
            : TypedResults.Ok(result);
    }

    private static async Task<Ok<RecurringEntryDto>> Skip(
        Guid id, DateOnly dueOn, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<SkipRecurringEntryCommand, RecurringEntryDto>(
            new SkipRecurringEntryCommand(BudgetEndpoints.Sub(user), id, dueOn), ct));
}
