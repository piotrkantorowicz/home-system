namespace Budget.Application.Commands.VoidIncome;

using Budget.Application.Common;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Shared.Abstractions.Cqrs;

internal sealed class VoidIncomeCommandHandler(
    BudgetAccessService access,
    IBudgetRepository budgets,
    IIncomeRepository incomes,
    IBudgetUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<VoidIncomeCommand, IncomeMutationResult>
{
    public async Task<IncomeMutationResult> HandleAsync(VoidIncomeCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);
        var income = await incomes.LoadAuthorizedAsync(budgets, caller, command.IncomeId, ct);

        var request = Income.RequestToVoid(income.Id, command.ExpectedRevision, command.Reason);
        if (await incomes.FindReplayAsync(caller, income.BudgetId, command.ClientRequestId, request, ct) is { } replay)
            return replay;

        // Voiding twice (even with a fresh key) is a completed transition: no second revision.
        if (income.IsVoided)
            return new IncomeMutationResult(income.Id.Value, income.Revision, Created: false);

        income.Void(command.ExpectedRevision, command.Reason, caller.Self, command.ClientRequestId, clock.GetUtcNow().UtcDateTime);
        await unitOfWork.CommitOrThrowConflictAsync(ct);

        return new IncomeMutationResult(income.Id.Value, income.Revision, Created: false);
    }
}
