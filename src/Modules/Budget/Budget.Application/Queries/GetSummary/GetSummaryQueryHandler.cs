namespace Budget.Application.Queries.GetSummary;

using System.Globalization;
using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class GetSummaryQueryHandler(BudgetAccessService access, IBudgetReadDbContext db)
    : IQueryHandler<GetSummaryQuery, SummaryDto>
{
    public async Task<SummaryDto> HandleAsync(GetSummaryQuery query, CancellationToken ct = default)
    {
        var errors = new List<ValidationError>();
        if (!BudgetMonth.TryParse(query.Month, out var month))
            errors.Add(new ValidationError(nameof(query.Month), "Month must be YYYY-MM."));
        var scope = query.Scope?.Trim().ToLowerInvariant();
        if (scope is not ("shared" or "personal"))
            errors.Add(new ValidationError(nameof(query.Scope), "Scope must be shared or personal."));
        if (errors.Count > 0)
            throw new CommandValidationException(nameof(GetSummaryQuery), errors);

        var caller = await access.RequireAccessAsync(query.AuthSubject, ct);
        var shared = scope == "shared";
        var currency = await db.Budgets.AsNoTracking()
            .Where(b => b.HouseholdId == caller.HouseholdId)
            .Select(b => b.Currency)
            .FirstOrDefaultAsync(ct);
        if (currency == default && !await db.Budgets.AnyAsync(b => b.HouseholdId == caller.HouseholdId, ct))
            throw new NotFoundException("Budget", caller.HouseholdId);

        var accounts = await db.AccountsInScope(caller, shared, query.OwnerPersonId)
            .Select(a => new { a.Id, a.Name, a.Visibility, a.OwnerPersonId, a.IsArchived })
            .ToListAsync(ct);
        var ids = accounts.Select(a => a.Id).ToList();

        var start = month.Start;
        var next = month.NextStart;
        var byAccount = await db.CountedExpenses(ids, start, next)
            .GroupBy(e => e.BudgetAccountId)
            .Select(g => new { AccountId = g.Key, Total = g.Sum(e => e.Amount), Count = g.Count() })
            .ToDictionaryAsync(g => g.AccountId, ct);
        var refundedByAccount = await db.CountedRefunds(ids, start, next)
            .GroupBy(r => r.AccountId)
            .Select(g => new { AccountId = g.Key, Total = g.Sum(r => r.Refund.Amount) })
            .ToDictionaryAsync(g => g.AccountId, g => g.Total, ct);
        var byCategory = await db.CategoryTotalsAsync(ids, start, next, ct);

        var limits = await db.MonthlyLimits.AsNoTracking()
            .Where(l => ids.Contains(l.BudgetAccountId) && l.MonthStart == start)
            .Select(l => new { l.BudgetAccountId, l.Amount, l.Revision })
            .ToListAsync(ct);

        var income = await db.IncomeTotalAsync(caller, shared, query.OwnerPersonId, start, next, ct);

        var limitByAccount = limits.ToDictionary(l => l.BudgetAccountId);

        static string F(decimal value) => value.ToString("F2", CultureInfo.InvariantCulture);

        var envelopes = accounts
            .Select(a =>
            {
                var gross = byAccount.GetValueOrDefault(a.Id)?.Total ?? 0m;
                var refunded = refundedByAccount.GetValueOrDefault(a.Id);
                limitByAccount.TryGetValue(a.Id, out var limit);
                return (Account: a, Gross: gross, Refunded: refunded, Spent: gross - refunded, Limit: limit);
            })
            .Where(x => !x.Account.IsArchived || x.Gross > 0 || x.Refunded > 0 || x.Limit is not null)
            .OrderBy(x => x.Account.Name, StringComparer.OrdinalIgnoreCase).ThenBy(x => x.Account.Id.Value)
            .Select(x => new SummaryEnvelopeDto(
                x.Account.Id.Value, x.Account.Name, x.Account.Visibility.ToString(), x.Account.OwnerPersonId, x.Account.IsArchived,
                F(x.Gross), F(x.Refunded), F(x.Spent),
                byAccount.GetValueOrDefault(x.Account.Id)?.Count ?? 0,
                x.Limit is null ? null : F(x.Limit.Amount),
                x.Limit?.Revision,
                x.Limit is null ? null : F(x.Limit.Amount - x.Spent),
                x.Limit is not null && x.Spent > x.Limit.Amount))
            .ToList();

        var categories = byCategory
            .OrderByDescending(c => c.Spent).ThenBy(c => c.Category.Value, StringComparer.Ordinal)
            .Select(c => new SummaryCategoryDto(c.Category.Value, F(c.Gross), F(c.Refunded), F(c.Spent)))
            .ToList();

        var gross = byAccount.Values.Sum(a => a.Total);
        var refunded = refundedByAccount.Values.Sum();
        var spent = gross - refunded;
        return new SummaryDto(
            month.ToString(), shared ? "Shared" : "Personal", currency.ToString(), F(gross), F(refunded), F(spent), byAccount.Values.Sum(a => a.Count),
            F(income), F(income - spent), envelopes, categories);
    }
}
