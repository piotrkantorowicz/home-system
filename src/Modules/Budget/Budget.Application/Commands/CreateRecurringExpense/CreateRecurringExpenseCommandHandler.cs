namespace Budget.Application.Commands.CreateRecurringExpense;

using System.Text.Json;
using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

/// <summary>Handles <see cref="CreateRecurringExpenseCommand"/>.</summary>
/// <param name="access">Resolves the caller.</param>
/// <param name="budgets">Finds the caller's budget.</param>
/// <param name="accounts">Loads the envelope.</param>
/// <param name="recurring">Stores the record and finds a retry.</param>
/// <param name="unitOfWork">Commits the change.</param>
/// <param name="db">Reads the categories.</param>
/// <param name="clock">Current time.</param>
internal sealed class CreateRecurringExpenseCommandHandler(
    BudgetAccessService access,
    IBudgetRepository budgets,
    IBudgetAccountRepository accounts,
    IRecurringExpenseRepository recurring,
    IBudgetUnitOfWork unitOfWork,
    IBudgetReadDbContext db,
    TimeProvider clock) : ICommandHandler<CreateRecurringExpenseCommand, CreateRecurringExpenseResult>
{
    /// <inheritdoc />
    public async Task<CreateRecurringExpenseResult> HandleAsync(CreateRecurringExpenseCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);
        var account = await accounts.LoadManageableAsync(budgets, caller, command.Terms.AccountId, ct);
        if (!RecurringShape.TryParseInterval(command.Interval, out var interval))
            throw new InvalidOperationException("Unvalidated interval.");

        // Authorised above; now recognise a retry before anything that can have changed since.
        var request = Normalise(command, interval);
        await recurring.LockRequestAsync(account.BudgetId, caller.PersonId, command.ClientRequestId, ct);
        if (await recurring.FindByRequestAsync(account.BudgetId, caller.PersonId, command.ClientRequestId, ct) is { } earlier)
        {
            return earlier.Request == request
                ? new CreateRecurringExpenseResult(earlier.ToDto(caller), Created: false)
                : throw new ConflictException("This request ID was already used for a different request.");
        }

        var terms = RecurringShape.Parse(command.Terms, caller, account);
        (await db.ReadCategoriesAsync(account.BudgetId, ct)).EnsureUsable(terms.Category);

        var added = RecurringExpense.Create(
            RecurringExpenseId.New(), account, terms, interval, command.StartsOn, command.EndsOn, caller.Self,
            command.ClientRequestId, request, clock.GetUtcNow().UtcDateTime);
        await recurring.AddAsync(added, ct);
        await unitOfWork.CommitAsync(ct);

        return new CreateRecurringExpenseResult(added.ToDto(caller), Created: true);
    }

    // Two spellings of the same submission give the same text.
    private static string Normalise(CreateRecurringExpenseCommand command, RecurrenceInterval interval)
    {
        var terms = command.Terms;
        _ = Merchant.TryNormalize(terms.Merchant, out var merchant);
        return JsonSerializer.Serialize(new
        {
            terms.AccountId,
            Amount = RecurringShape.AmountOf(terms.Amount).ToString(),
            Category = RecurringShape.CategoryOf(terms.Category).Value,
            FundingSource = RecurringShape.Funding(terms.FundingSource).ToString(),
            terms.PaidByPersonId,
            ParticipantIds = (terms.ParticipantIds ?? []).Order(),
            Description = Expense.NormalizeDescription(terms.Description),
            Merchant = merchant,
            Interval = interval.ToString(),
            command.StartsOn,
            command.EndsOn,
        });
    }
}
