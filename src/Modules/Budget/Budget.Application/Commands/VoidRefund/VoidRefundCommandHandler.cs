namespace Budget.Application.Commands.VoidRefund;

using Budget.Application.Commands.RecordRefund;
using Budget.Application.Common;
using Budget.Domain.Abstractions;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

/// <summary>Handles <see cref="VoidRefundCommand"/>.</summary>
/// <param name="access">Resolves the caller.</param>
/// <param name="budgets">Finds the caller's budget.</param>
/// <param name="accounts">Loads the envelope.</param>
/// <param name="expenses">Loads the expense with its refunds.</param>
/// <param name="unitOfWork">Commits the change.</param>
/// <param name="clock">Current time.</param>
internal sealed class VoidRefundCommandHandler(
    BudgetAccessService access,
    IBudgetRepository budgets,
    IBudgetAccountRepository accounts,
    IExpenseRepository expenses,
    IBudgetUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<VoidRefundCommand, RefundMutationResult>
{
    /// <inheritdoc />
    public async Task<RefundMutationResult> HandleAsync(VoidRefundCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);
        var (expense, _) = await ExpenseMutationSupport.LoadAuthorizedAsync(caller, budgets, accounts, expenses, command.ExpenseId, ct);

        var refund = expense.VoidRefund(
            RefundId.From(command.RefundId), command.ExpectedRevision, command.Reason, caller.Self, clock.GetUtcNow().UtcDateTime)
            ?? throw new NotFoundException("Refund", command.RefundId);
        await unitOfWork.CommitOrThrowConflictAsync(ct);
        return new RefundMutationResult(refund.Id.Value, refund.Revision, Created: false);
    }
}
