namespace Budget.Application.Commands.UpdateIncome;

using Budget.Application.Common;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

internal sealed class UpdateIncomeCommandHandler(
    BudgetAccessService access,
    IBudgetRepository budgets,
    IIncomeRepository incomes,
    IBudgetUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<UpdateIncomeCommand, IncomeMutationResult>
{
    public async Task<IncomeMutationResult> HandleAsync(UpdateIncomeCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);
        var income = await incomes.LoadAuthorizedAsync(budgets, caller, command.IncomeId, ct);

        // Shape was checked by UpdateIncomeCommandValidator before the handler runs.
        if (!Money.TryParsePositive(command.Amount, out var amount))
            throw new InvalidOperationException("Unvalidated amount.");

        var request = Income.RequestToUpdate(
            income.Id, command.ExpectedRevision, command.Reason, amount, command.ReceivedOn, command.Source, command.Note);
        if (await incomes.FindReplayAsync(caller, income.BudgetId, command.ClientRequestId, request, ct) is { } replay)
            return replay;

        income.Update(
            command.ExpectedRevision, command.Reason, amount, command.ReceivedOn, command.Source, command.Note,
            caller.Self, command.ClientRequestId, clock.GetUtcNow().UtcDateTime);
        await unitOfWork.CommitOrThrowConflictAsync(ct);

        return new IncomeMutationResult(income.Id.Value, income.Revision, Created: false);
    }
}
