namespace Budget.Application.Queries.ListExpenses;

using System.Globalization;
using Budget.Application.Commands.CreateExpense;
using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

internal sealed class ListExpensesQueryHandler(BudgetAccessService access, IBudgetReadDbContext db)
    : IQueryHandler<ListExpensesQuery, ExpenseListDto>
{

    public async Task<ExpenseListDto> HandleAsync(ListExpensesQuery query, CancellationToken ct = default)
    {
        var errors = Validate(query, out var categories, out var amount);
        var scope = query.Scope?.Trim().ToLowerInvariant();
        if (scope is not (null or "shared" or "personal"))
            errors.Add(new ValidationError(nameof(query.Scope), "Scope must be shared or personal."));
        if (errors.Count > 0)
            throw new CommandValidationException(nameof(ListExpensesQuery), errors);

        var caller = await access.RequireAccessAsync(query.AuthSubject, ct);
        var page = Math.Max(query.Page, 1);
        var pageSize = Math.Clamp(query.PageSize, 1, ListExpensesQuery.MaxPageSize);

        var expenses = db.VisibleTo(caller);
        if (scope is not null)
        {
            var inScope = db.BudgetAccounts.InScope(caller, scope == "shared", query.OwnerPersonId).Select(a => a.Id);
            expenses = expenses.Where(e => inScope.Contains(e.BudgetAccountId));
        }

        if (!query.IncludeVoided) expenses = expenses.Where(e => !e.IsVoided);
        if (query.AccountId is { } accountId)
        {
            var id = BudgetAccountId.From(accountId);
            expenses = expenses.Where(e => e.BudgetAccountId == id);
        }

        if (categories.Count > 0) expenses = expenses.InAnyCategory(categories);
        if (amount is { } a) expenses = expenses.Where(e => e.Amount == a.Amount);
        if (query.From is { } from) expenses = expenses.Where(e => e.OccurredOn >= from);
        if (query.To is { } to) expenses = expenses.Where(e => e.OccurredOn <= to);
        if (query.Search?.Trim() is { Length: > 0 } search)
        {
            var pattern = $"%{search.ToLowerInvariant().Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
#pragma warning disable CA1304, CA1311 // translated to SQL lower(); EF cannot translate ToLowerInvariant or a culture overload
            // A text that is an amount also finds that exact amount.
            expenses = SearchAmount.TryParse(search, out var sum)
                ? expenses.Where(e => e.Amount == sum.Amount || (e.Description != null && EF.Functions.Like(e.Description.ToLower(), pattern, "\\")))
                : expenses.Where(e => e.Description != null && EF.Functions.Like(e.Description.ToLower(), pattern, "\\"));
#pragma warning restore CA1304, CA1311
        }

        if (query.ExcludeId is { } exclude)
        {
            var id = ExpenseId.From(exclude);
            expenses = expenses.Where(e => e.Id != id);
        }

        var total = await expenses.CountAsync(ct);

        // Aggregates cover every page of the filtered set; a voided expense never counts.
        var active = expenses.Where(e => !e.IsVoided);
        var days = await active
            .GroupBy(e => e.OccurredOn)
            .Select(g => new { Date = g.Key, Total = g.Sum(e => e.Amount), Count = g.Count() })
            .OrderByDescending(d => d.Date)
            .ToListAsync(ct);

        // The count is of expenses; under a category filter the money is only that of the matching lines. It is a
        // second query, so a correction saved in between can leave a day without a total.
        var totals = categories.Count == 0
            ? days.ToDictionary(d => d.Date, d => d.Total)
            : await active.CategoryAmounts()
                .Where(a => categories.Contains(a.Category))
                .GroupBy(a => a.OccurredOn)
                .Select(g => new { Date = g.Key, Total = g.Sum(a => a.Amount) })
                .ToDictionaryAsync(d => d.Date, d => d.Total, ct);
        var callerId = caller.PersonId;
        decimal? yourShare = categories.Count > 0
            ? null
            : await active
                .SelectMany(e => e.Shares.Where(s => s.PersonId == callerId))
                .SumAsync(s => (decimal?)s.Amount, ct) ?? 0m;

        var rows = await expenses
            .OrderByDescending(e => e.OccurredOn).ThenByDescending(e => e.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(ExpenseReadExtensions.ToRow)
            .ToListAsync(ct);

        static string F(decimal value) => value.ToString("F2", CultureInfo.InvariantCulture);

        return new ExpenseListDto(
            [.. rows.Select(r => r.ToDto(caller))], total, page, pageSize,
            days.Sum(d => d.Count), F(totals.Values.Sum()), yourShare is { } share ? F(share) : null,
            [.. days.Select(d => new ExpenseDayTotalDto(d.Date, F(totals.GetValueOrDefault(d.Date)), d.Count))]);
    }

    private static List<ValidationError> Validate(ListExpensesQuery query, out List<ExpenseCategoryCode> categories, out Money? amount)
    {
        var errors = new List<ValidationError>();
        categories = [];
        amount = null;

        foreach (var sent in query.Categories ?? [])
        {
            if (CreateExpenseCommandValidator.TryParseCategory(sent, out var parsed)) categories.Add(parsed);
            else errors.Add(new ValidationError("Category", "Unknown category."));
        }

        if (query.Amount is not null)
        {
            if (Money.TryParsePositive(query.Amount, out var parsed)) amount = parsed;
            else errors.Add(new ValidationError(nameof(query.Amount), "Amount must be a positive number with at most two decimals."));
        }

        if (query.From > query.To)
            errors.Add(new ValidationError(nameof(query.From), "From must not be after To."));

        return errors;
    }
}
