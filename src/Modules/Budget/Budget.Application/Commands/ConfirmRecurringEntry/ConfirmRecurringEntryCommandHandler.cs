namespace Budget.Application.Commands.ConfirmRecurringEntry;

using Budget.Application.Commands.CreateExpense;
using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

/// <summary>Handles <see cref="ConfirmRecurringEntryCommand"/>: the expense and the decision are stored in one transaction.</summary>
/// <param name="support">Loads the recurring expense with the caller's access.</param>
/// <param name="budgets">Finds the caller's budget.</param>
/// <param name="accounts">Loads another envelope.</param>
/// <param name="expenses">Stores the expense and finds a retry.</param>
/// <param name="unitOfWork">Commits both.</param>
/// <param name="db">Reads the categories.</param>
/// <param name="clock">Current time.</param>
internal sealed class ConfirmRecurringEntryCommandHandler(
    RecurringMutationSupport support,
    IBudgetRepository budgets,
    IBudgetAccountRepository accounts,
    IExpenseRepository expenses,
    IBudgetUnitOfWork unitOfWork,
    IBudgetReadDbContext db,
    TimeProvider clock) : ICommandHandler<ConfirmRecurringEntryCommand, ExpenseMutationResult>
{
    /// <inheritdoc />
    public async Task<ExpenseMutationResult> HandleAsync(ConfirmRecurringEntryCommand command, CancellationToken ct = default)
    {
        var (caller, recurring, account) = await support.LoadAsync(command.AuthSubject, command.RecurringExpenseId, ct);

        var target = account;
        if (command.AccountId is { } other && other != account.Id.Value)
        {
            target = await accounts.LoadManageableAsync(budgets, caller, other, ct);
            Expense.EnsureCanMove(account, target);
        }

        var amount = command.Amount is null ? Money.FromDecimal(recurring.Amount) : RecurringShape.AmountOf(command.Amount);
        var category = command.Category is null ? recurring.Category : RecurringShape.CategoryOf(command.Category);
        var occurredOn = command.OccurredOn ?? command.DueOn;
        var description = command.Description is null ? recurring.Description : Expense.NormalizeDescription(command.Description);
        var merchant = recurring.Merchant;
        if (command.Merchant is not null)
            _ = Merchant.TryNormalize(command.Merchant, out merchant);

        // Who pays and who shares belong together: a mix of both sources could be neither's intention.
        var sendsParties = command.FundingSource is not null || command.PaidByPersonId is not null || command.ParticipantIds is not null;
        var funding = sendsParties ? RecurringShape.Funding(command.FundingSource) : recurring.FundingSource;
        var payerId = sendsParties ? command.PaidByPersonId : recurring.PaidByPersonId;
        if (target.Visibility == AccountVisibility.Personal)
            payerId = target.OwnerPersonId;
        List<Guid> participantIds = [.. (sendsParties ? command.ParticipantIds ?? [] : recurring.Participants.Select(p => p.PersonId)).Order()];

        var request = new ExpenseRequest(
            "Create", target.Id.Value, amount.ToString(), category.LegacyCategory, occurredOn, funding, payerId, participantIds,
            Description: description, CategoryCode: category.Value, Merchant: merchant,
            RecurringExpenseId: recurring.Id.Value, DueOn: command.DueOn);

        // A retry is recognised before anything that can have changed since.
        await expenses.LockRequestAsync(recurring.BudgetId, caller.PersonId, command.ClientRequestId, ct);
        if (await expenses.FindRevisionByRequestAsync(recurring.BudgetId, caller.PersonId, command.ClientRequestId, ct) is { } previous)
        {
            return previous.Request.Matches(request)
                ? new ExpenseMutationResult(previous.ExpenseId.Value, previous.RevisionNumber, Created: false)
                : throw new ConflictException("This request ID was already used for a different request.");
        }

        var now = clock.GetUtcNow().UtcDateTime;
        var id = ExpenseId.New();
        recurring.Confirm(command.DueOn, id, caller.Self, now);

        (await db.ReadCategoriesAsync(recurring.BudgetId, ct)).EnsureUsable(category);
        var (paidBy, participants) = ExpenseParties.Resolve(caller, target, funding, payerId, participantIds);
        var expense = Expense.Create(
            id, target, amount, CategorySplit.Of(category), occurredOn, funding, paidBy, caller.Self, participants,
            command.ClientRequestId, now, description, merchant: merchant, entry: (recurring.Id, command.DueOn));

        await expenses.AddAsync(expense, ct);
        await unitOfWork.CommitOrThrowConflictAsync(ct);
        return new ExpenseMutationResult(expense.Id.Value, expense.Revision, Created: true);
    }
}
