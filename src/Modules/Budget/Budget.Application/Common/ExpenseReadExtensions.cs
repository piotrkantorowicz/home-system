namespace Budget.Application.Common;

using System.Globalization;
using System.Linq.Expressions;
using Budget.Application.Persistence;
using Budget.Application.Queries.GetExpense;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

/// <summary>Visibility and projection shared by every expense read.</summary>
internal static class ExpenseReadExtensions
{
    /// <summary>
    /// Expenses in envelopes the caller may see — applied first, so hidden envelopes never reach a
    /// filter, a count, a page or a duplicate match. Archived envelopes keep their history visible.
    /// </summary>
    public static IQueryable<Expense> VisibleTo(this IBudgetReadDbContext db, BudgetCaller caller)
    {
        var accountIds = db.BudgetAccounts
            .Where(a => db.Budgets.Any(b => b.Id == a.BudgetId && b.HouseholdId == caller.HouseholdId))
            .VisibleTo(caller)
            .Select(a => a.Id);

        return db.Expenses.AsNoTracking().Where(e => accountIds.Contains(e.BudgetAccountId));
    }

    /// <summary>
    /// Turns expenses into category amounts: the lines of split ones, the whole amount of the others. Every total
    /// by category goes through here, so that they agree.
    /// </summary>
    public static IQueryable<CategoryAmount> CategoryAmounts(this IQueryable<Expense> expenses)
        => from e in expenses
           from line in e.CategoryLines.Where(l => l.Revision == e.Revision).DefaultIfEmpty()
           select new CategoryAmount
           {
               AccountId = e.BudgetAccountId,
               OccurredOn = e.OccurredOn,
               Category = line == null ? e.Category : line.Category,
               Amount = line == null ? e.Amount : line.Amount,
           };

    /// <summary>Expenses with at least one of the categories. The main category of a split expense is one of its lines.</summary>
    public static IQueryable<Expense> InAnyCategory(this IQueryable<Expense> expenses, IReadOnlyCollection<ExpenseCategoryCode> categories)
        => expenses.Where(e => categories.Contains(e.Category)
            || e.CategoryLines.Any(l => l.Revision == e.Revision && categories.Contains(l.Category)));

    public static readonly Expression<Func<Expense, ExpenseRow>> ToRow = e => new ExpenseRow(
        e.Id.Value, e.BudgetAccountId.Value, e.Amount, e.Category.Value, e.OccurredOn, e.Description, e.FundingSource.ToString(),
        e.PaidByPersonId, e.PaidByDisplayName, e.AddedByPersonId, e.AddedByDisplayName, e.Revision, e.CreatedAt, e.IsVoided,
        e.Shares.OrderBy(s => s.PersonId).Select(s => new ShareRow(s.PersonId, s.PersonDisplayName, s.Amount)).ToList(),
        e.Merchant,
        e.CategoryLines.Where(l => l.Revision == e.Revision).Select(l => new LineRow(l.Category.Value, l.Amount)).ToList(),
        e.Refunds.Where(r => !r.IsVoided).Sum(r => r.Amount));

    /// <summary>The lines as shown, the largest first; one line with the whole amount when the expense is not split.</summary>
    public static IReadOnlyList<ExpenseLineDto> ToLines(string category, decimal amount, IReadOnlyCollection<LineRow> lines)
        => [.. (lines.Count == 0 ? [new LineRow(category, amount)] : lines)
            .OrderByDescending(l => l.Amount).ThenBy(l => l.Category, StringComparer.Ordinal)
            .Select(l => new ExpenseLineDto(l.Category, l.Amount.ToString("F2", CultureInfo.InvariantCulture)))];

    /// <summary>Maps a row to its DTO: current roster names for members, stored snapshots for everyone else.</summary>
    public static ExpenseDto ToDto(this ExpenseRow r, BudgetCaller caller)
    {
        string Name(Guid id, string stored) => caller.Members.FirstOrDefault(m => m.PersonId == id)?.DisplayName ?? stored;

        return new ExpenseDto(
            r.Id, r.AccountId, r.Amount.ToString("F2", CultureInfo.InvariantCulture), r.Category, r.OccurredOn, r.Description, r.FundingSource,
            r.PaidByPersonId, r.PaidByPersonId is { } payer ? Name(payer, r.PaidByDisplayName ?? "") : null,
            r.AddedByPersonId, Name(r.AddedByPersonId, r.AddedByDisplayName), r.Revision, r.CreatedAt, r.IsVoided,
            [.. r.Shares.Select(s => new ExpenseShareDto(s.PersonId, Name(s.PersonId, s.DisplayName), s.Amount.ToString("F2", CultureInfo.InvariantCulture)))],
            r.Merchant, ToLines(r.Category, r.Amount, r.Lines), r.Refunded.ToString("F2", CultureInfo.InvariantCulture));
    }
}

internal sealed record ShareRow(Guid PersonId, string DisplayName, decimal Amount);

internal sealed record LineRow(string Category, decimal Amount);

internal sealed record ExpenseRow(
    Guid Id, Guid AccountId, decimal Amount, string Category, DateOnly OccurredOn, string? Description, string FundingSource,
    Guid? PaidByPersonId, string? PaidByDisplayName, Guid AddedByPersonId, string AddedByDisplayName,
    int Revision, DateTime CreatedAt, bool IsVoided, List<ShareRow> Shares,
    string? Merchant, List<LineRow> Lines, decimal Refunded);
