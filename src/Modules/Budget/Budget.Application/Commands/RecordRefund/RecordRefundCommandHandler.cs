namespace Budget.Application.Commands.RecordRefund;

using System.Text.Json;
using Budget.Application.Common;
using Budget.Domain.Abstractions;
using Budget.Domain.Entities;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

/// <summary>Handles <see cref="RecordRefundCommand"/>. The lock of the expense keeps two refunds at once within its amount.</summary>
/// <param name="access">Resolves the caller.</param>
/// <param name="budgets">Finds the caller's budget.</param>
/// <param name="accounts">Loads the envelope.</param>
/// <param name="expenses">Loads the expense and finds a retry.</param>
/// <param name="unitOfWork">Commits the change.</param>
/// <param name="clock">Current time.</param>
internal sealed class RecordRefundCommandHandler(
    BudgetAccessService access,
    IBudgetRepository budgets,
    IBudgetAccountRepository accounts,
    IExpenseRepository expenses,
    IBudgetUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<RecordRefundCommand, RefundMutationResult>
{
    /// <inheritdoc />
    public async Task<RefundMutationResult> HandleAsync(RecordRefundCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);
        var (expense, _) = await ExpenseMutationSupport.LoadAuthorizedAsync(caller, budgets, accounts, expenses, command.ExpenseId, ct);

        if (!Money.TryParsePositive(command.Amount, out var amount))
            throw new InvalidOperationException("Unvalidated amount.");
        var lines = command.Lines is null ? null : CategoryInput.ParseLines(command.Lines);
        var request = Normalise(command, amount, lines);

        await expenses.LockRequestAsync(expense.BudgetId, caller.PersonId, command.ClientRequestId, ct);
        if (await expenses.FindRefundByRequestAsync(expense.BudgetId, caller.PersonId, command.ClientRequestId, ct) is { } earlier)
        {
            return earlier.Request == request
                // The first answer, also when the refund was voided since.
                ? new RefundMutationResult(earlier.Id.Value, Revision: 1, Created: false)
                : throw new ConflictException("This request ID was already used for a different request.");
        }

        var refund = expense.RecordRefund(
            RefundId.New(), command.ExpectedRevision, amount, command.ReceivedOn, command.Note, lines, caller.Self, command.ClientRequestId, request,
            clock.GetUtcNow().UtcDateTime);
        await unitOfWork.CommitOrThrowConflictAsync(ct);
        return new RefundMutationResult(refund.Id.Value, refund.Revision, Created: true);
    }

    // Two spellings of the same submission give the same text.
    private static string Normalise(RecordRefundCommand command, Money amount, IReadOnlyCollection<CategoryLine>? lines)
        => JsonSerializer.Serialize(new
        {
            command.ExpenseId,
            command.ExpectedRevision,
            Amount = amount.ToString(),
            command.ReceivedOn,
            Note = Refund.NormalizeNote(command.Note),
            Lines = lines?.OrderBy(l => l.Category.Value, StringComparer.Ordinal).Select(l => new { Category = l.Category.Value, Amount = l.Amount.ToString() }),
        });
}
