namespace Budget.Application.Common;

using System.Globalization;
using System.Linq.Expressions;
using Budget.Application.Persistence;
using Budget.Application.Queries.ListRecurringExpenses;
using Budget.Domain.Aggregates;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

/// <summary>Reads recurring expenses; who sees one follows from its envelope.</summary>
internal static class RecurringReadExtensions
{
    /// <summary>Whether the scope is the shared one.</summary>
    /// <param name="query">Name of the query, for the error.</param>
    /// <param name="scope">Raw input.</param>
    /// <exception cref="CommandValidationException">Neither <c>shared</c> nor <c>personal</c>.</exception>
    public static bool ParseScope(string query, string? scope) => scope?.Trim().ToLowerInvariant() switch
    {
        "shared" => true,
        "personal" => false,
        _ => throw new CommandValidationException(query, [new ValidationError("Scope", "Scope must be shared or personal.")]),
    };

    /// <summary>The recurring expenses in the envelopes of one scope that the caller can see.</summary>
    /// <param name="db">Read context.</param>
    /// <param name="caller">The caller.</param>
    /// <param name="shared">Household envelopes, or one person's.</param>
    /// <param name="ownerPersonId">Whose personal envelopes; the caller when <see langword="null"/>.</param>
    public static IQueryable<RecurringExpense> RecurringInScope(this IBudgetReadDbContext db, BudgetCaller caller, bool shared, Guid? ownerPersonId)
    {
        var accountIds = db.BudgetAccounts
            .Where(a => db.Budgets.Any(b => b.Id == a.BudgetId && b.HouseholdId == caller.HouseholdId))
            .VisibleTo(caller)
            .InScope(caller, shared, ownerPersonId)
            .Select(a => a.Id);
        return db.RecurringExpenses.AsNoTracking().Where(r => accountIds.Contains(r.BudgetAccountId));
    }

    /// <summary>Projection to the columns a DTO needs.</summary>
    public static readonly Expression<Func<RecurringExpense, RecurringExpenseRow>> ToRow = r => new RecurringExpenseRow(
        r.Id.Value, r.BudgetAccountId.Value, r.Amount, r.Category.Value, r.Description, r.Merchant, r.FundingSource.ToString(),
        r.PaidByPersonId, r.PaidByDisplayName,
        r.Participants.OrderBy(p => p.PersonId).Select(p => new RecurringParticipantDto(p.PersonId, p.PersonDisplayName)).ToList(),
        r.Interval.ToString(), r.StartsOn, r.EndsOn, r.PausedOn, r.AddedByPersonId, r.AddedByDisplayName, r.Revision, r.CreatedAt);

    private static readonly Func<RecurringExpense, RecurringExpenseRow> RowOf = ToRow.Compile();

    /// <summary>The DTO of a loaded record.</summary>
    /// <param name="recurring">The record.</param>
    /// <param name="caller">Gives the current names.</param>
    public static RecurringExpenseDto ToDto(this RecurringExpense recurring, BudgetCaller caller) => RowOf(recurring).ToDto(caller);

    /// <summary>The DTO of a row, with current names where the person is still a member.</summary>
    /// <param name="r">The row.</param>
    /// <param name="caller">Gives the current names.</param>
    public static RecurringExpenseDto ToDto(this RecurringExpenseRow r, BudgetCaller caller)
    {
        string Name(Guid id, string stored) => caller.FindMember(id)?.DisplayName ?? stored;

        return new RecurringExpenseDto(
            r.Id, r.AccountId, r.Amount.ToString("F2", CultureInfo.InvariantCulture), r.Category, r.Description, r.Merchant, r.FundingSource,
            r.PaidByPersonId, r.PaidByPersonId is { } payer ? Name(payer, r.PaidByDisplayName ?? "") : null,
            [.. r.Participants.Select(p => p with { PersonDisplayName = Name(p.PersonId, p.PersonDisplayName) })],
            r.Interval, r.StartsOn, r.EndsOn, r.PausedOn, r.AddedByPersonId, Name(r.AddedByPersonId, r.AddedByDisplayName), r.Revision, r.CreatedAt);
    }
}
