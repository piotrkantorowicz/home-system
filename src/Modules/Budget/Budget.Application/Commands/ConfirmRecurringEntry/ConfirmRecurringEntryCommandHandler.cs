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

        var target = command.AccountId is { } other && other != account.Id.Value
            ? await accounts.LoadManageableAsync(budgets, caller, other, ct)
            : account;
        var owner = target.Visibility == AccountVisibility.Personal ? target.OwnerPersonId : null;

        // A retry is recognised before anything that can have changed since. What the command leaves out is then
        // compared as it was recorded: the recurring expense can have been edited in between.
        await expenses.LockRequestAsync(recurring.BudgetId, caller.PersonId, command.ClientRequestId, ct);
        if (await expenses.FindRevisionByRequestAsync(recurring.BudgetId, caller.PersonId, command.ClientRequestId, ct) is { } previous)
        {
            return previous.Request.Matches(Complete(command, previous.Request, owner))
                ? new ExpenseMutationResult(previous.ExpenseId.Value, previous.RevisionNumber, Created: false)
                : throw new ConflictException("This request ID was already used for a different request.");
        }

        if (target != account)
            Expense.EnsureCanMove(account, target);

        var request = Complete(command, Proposal(recurring), owner);
        var (amount, category) = (RecurringShape.AmountOf(request.Amount), request.ResolveCategory());

        var now = clock.GetUtcNow().UtcDateTime;
        var id = ExpenseId.New();
        recurring.Confirm(command.DueOn, id, caller.Self, now);

        (await db.ReadCategoriesAsync(recurring.BudgetId, ct)).EnsureUsable(category);
        var (paidBy, participants) = ExpenseParties.Resolve(
            caller, target, request.FundingSource, SendsParties(command) ? command.PaidByPersonId : request.PaidByPersonId, request.ParticipantIds);
        var expense = Expense.Create(
            id, target, amount, CategorySplit.Of(category), request.OccurredOn, request.FundingSource, paidBy, caller.Self, participants,
            command.ClientRequestId, now, request.Description, merchant: request.Merchant, entry: (recurring.Id, command.DueOn));

        await expenses.AddAsync(expense, ct);
        await unitOfWork.CommitOrThrowConflictAsync(ct);
        return new ExpenseMutationResult(expense.Id.Value, expense.Revision, Created: true);
    }

    private static ExpenseRequest Proposal(RecurringExpense recurring)
        => new(
            "Create", recurring.BudgetAccountId.Value, Money.FromDecimal(recurring.Amount).ToString(), recurring.Category.LegacyCategory, default,
            recurring.FundingSource, recurring.PaidByPersonId, [.. recurring.Participants.Select(p => p.PersonId).Order()],
            Description: recurring.Description, CategoryCode: recurring.Category.Value, Merchant: recurring.Merchant);

    // Who pays and who shares belong together: a mix of both sources could be neither's intention.
    private static bool SendsParties(ConfirmRecurringEntryCommand command)
        => command.FundingSource is not null || command.PaidByPersonId is not null || command.ParticipantIds is not null;

    /// <summary>The command as a request, with <paramref name="defaults"/> for what it leaves out.</summary>
    private static ExpenseRequest Complete(ConfirmRecurringEntryCommand command, ExpenseRequest defaults, Guid? owner)
    {
        var request = defaults with
        {
            AccountId = command.AccountId ?? defaults.AccountId,
            OccurredOn = command.OccurredOn ?? command.DueOn,
            RecurringExpenseId = command.RecurringExpenseId,
            DueOn = command.DueOn,
        };

        if (command.Amount is not null)
            request = request with { Amount = RecurringShape.AmountOf(command.Amount).ToString() };
        if (command.Category is not null)
        {
            var category = RecurringShape.CategoryOf(command.Category);
            request = request with { Category = category.LegacyCategory, CategoryCode = category.Value };
        }

        if (command.Description is not null)
            request = request with { Description = Expense.NormalizeDescription(command.Description) };
        if (command.Merchant is not null)
        {
            _ = Merchant.TryNormalize(command.Merchant, out var merchant);
            request = request with { Merchant = merchant };
        }

        if (SendsParties(command))
        {
            request = request with
            {
                FundingSource = RecurringShape.Funding(command.FundingSource),
                PaidByPersonId = command.PaidByPersonId,
                ParticipantIds = [.. (command.ParticipantIds ?? []).Order()],
            };
        }

        return owner is null ? request : request with { PaidByPersonId = owner };
    }
}
