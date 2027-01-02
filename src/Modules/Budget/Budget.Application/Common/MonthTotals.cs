namespace Budget.Application.Common;

using Budget.Application.Persistence;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// What counts as spending and income between two dates. The summary and the plan both add up with these, so
/// that their totals agree. Dates are from the first day up to, but without, <c>before</c>.
/// </summary>
internal static class MonthTotals
{
    /// <summary>The caller's envelopes of one scope. Visibility first, then scope: another person's private envelope can never be summed.</summary>
    public static IQueryable<BudgetAccount> AccountsInScope(
        this IBudgetReadDbContext db, BudgetCaller caller, bool shared, Guid? ownerPersonId)
        => db.BudgetAccounts.AsNoTracking()
            .Where(a => db.Budgets.Any(b => b.Id == a.BudgetId && b.HouseholdId == caller.HouseholdId))
            .VisibleTo(caller)
            .InScope(caller, shared, ownerPersonId);

    /// <summary>Expenses by purchase date; voided ones are left out.</summary>
    public static IQueryable<Expense> CountedExpenses(
        this IBudgetReadDbContext db, IReadOnlyCollection<BudgetAccountId> accountIds, DateOnly from, DateOnly before)
        => db.Expenses.AsNoTracking()
            .Where(e => accountIds.Contains(e.BudgetAccountId) && !e.IsVoided && e.OccurredOn >= from && e.OccurredOn < before);

    /// <summary>Refunds by the date they came back, for the envelope of their expense; voided ones are left out.</summary>
    public static IQueryable<CountedRefund> CountedRefunds(
        this IBudgetReadDbContext db, BudgetId budgetId, IReadOnlyCollection<BudgetAccountId> accountIds, DateOnly from, DateOnly before)
        => db.Refunds.AsNoTracking()
            .Where(r => r.BudgetId == budgetId && !r.IsVoided && r.ReceivedOn >= from && r.ReceivedOn < before)
            .Join(
                db.Expenses.Where(e => accountIds.Contains(e.BudgetAccountId)),
                r => r.ExpenseId,
                e => e.Id,
                (r, e) => new CountedRefund { Refund = r, AccountId = e.BudgetAccountId });

    /// <summary>Spending by category, also of categories that only have refunds. In no particular order.</summary>
    public static async Task<IReadOnlyList<CategoryTotal>> CategoryTotalsAsync(
        this IBudgetReadDbContext db, BudgetId budgetId, IReadOnlyCollection<BudgetAccountId> accountIds, DateOnly from, DateOnly before,
        CancellationToken ct)
    {
        // A change saved between these two queries can make them differ for this one answer; the next one is right again.
        var gross = await db.CountedExpenses(accountIds, from, before).CategoryAmounts()
            .GroupBy(a => a.Category)
            .Select(g => new { Category = g.Key, Total = g.Sum(a => a.Amount) })
            .ToDictionaryAsync(g => g.Category, g => g.Total, ct);
        var refunded = await db.CountedRefunds(budgetId, accountIds, from, before)
            .SelectMany(r => r.Refund.CategoryLines)
            .GroupBy(l => l.Category)
            .Select(g => new { Category = g.Key, Total = g.Sum(l => l.Amount) })
            .ToDictionaryAsync(g => g.Category, g => g.Total, ct);

        return [.. gross.Keys.Union(refunded.Keys).Select(c => new CategoryTotal(c, gross.GetValueOrDefault(c), refunded.GetValueOrDefault(c)))];
    }

    /// <summary>Income of one scope by the date it came in; voided income is left out.</summary>
    public static async Task<decimal> IncomeTotalAsync(
        this IBudgetReadDbContext db, BudgetCaller caller, bool shared, Guid? ownerPersonId, DateOnly from, DateOnly before, CancellationToken ct)
        => await db.IncomesVisibleTo(caller)
            .InScope(caller, shared, ownerPersonId)
            .Where(i => !i.IsVoided && i.ReceivedOn >= from && i.ReceivedOn < before)
            .SumAsync(i => (decimal?)i.Amount, ct) ?? 0m;
}
