namespace Budget.Application.Commands.UpdateRecurringExpense;

using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Application.Queries.ListRecurringExpenses;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Shared.Abstractions.Cqrs;

/// <summary>Handles <see cref="UpdateRecurringExpenseCommand"/>.</summary>
/// <param name="support">Loads the record with the caller's access.</param>
/// <param name="budgets">Finds the caller's budget.</param>
/// <param name="accounts">Loads the new envelope.</param>
/// <param name="unitOfWork">Commits the change.</param>
/// <param name="db">Reads the categories.</param>
internal sealed class UpdateRecurringExpenseCommandHandler(
    RecurringMutationSupport support,
    IBudgetRepository budgets,
    IBudgetAccountRepository accounts,
    IBudgetUnitOfWork unitOfWork,
    IBudgetReadDbContext db) : ICommandHandler<UpdateRecurringExpenseCommand, RecurringExpenseDto>
{
    /// <inheritdoc />
    public async Task<RecurringExpenseDto> HandleAsync(UpdateRecurringExpenseCommand command, CancellationToken ct = default)
    {
        var (caller, recurring, account) = await support.LoadAsync(command.AuthSubject, command.RecurringExpenseId, ct);

        (BudgetAccount From, BudgetAccount To)? move = null;
        if (command.Terms.AccountId != account.Id.Value)
        {
            move = (account, await accounts.LoadManageableAsync(budgets, caller, command.Terms.AccountId, ct));
            Expense.EnsureCanMove(move.Value.From, move.Value.To);
        }

        var terms = RecurringShape.Parse(command.Terms, caller, move?.To ?? account);
        if (terms.Category != recurring.Category)
            (await db.ReadCategoriesAsync(account.BudgetId, ct)).EnsureUsable(terms.Category);

        recurring.Update(command.ExpectedRevision, terms, command.EndsOn, move);
        await unitOfWork.CommitOrThrowConflictAsync(ct);
        return recurring.ToDto(caller);
    }
}
