namespace Budget.Application.Queries.ListIncomes;

using System.Globalization;
using Budget.Application.Common;
using Budget.Application.Persistence;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

internal sealed class ListIncomesQueryHandler(BudgetAccessService access, IBudgetReadDbContext db)
    : IQueryHandler<ListIncomesQuery, IncomeListDto>
{
    public async Task<IncomeListDto> HandleAsync(ListIncomesQuery query, CancellationToken ct = default)
    {
        List<ValidationError> errors = [];
        var scope = query.Scope?.Trim().ToLowerInvariant();
        if (scope is not ("shared" or "personal"))
            errors.Add(new ValidationError(nameof(query.Scope), "Scope must be shared or personal."));
        if (query.From > query.To)
            errors.Add(new ValidationError(nameof(query.From), "From must not be after To."));
        if (errors.Count > 0)
            throw new CommandValidationException(nameof(ListIncomesQuery), errors);

        var caller = await access.RequireAccessAsync(query.AuthSubject, ct);
        var page = Math.Clamp(query.Page, 1, int.MaxValue / ListIncomesQuery.MaxPageSize); // the offset stays an int
        var pageSize = Math.Clamp(query.PageSize, 1, ListIncomesQuery.MaxPageSize);

        var incomes = db.IncomesVisibleTo(caller).InScope(caller, scope == "shared", query.OwnerPersonId);
        if (!query.IncludeVoided) incomes = incomes.Where(i => !i.IsVoided);
        if (query.From is { } from) incomes = incomes.Where(i => i.ReceivedOn >= from);
        if (query.To is { } to) incomes = incomes.Where(i => i.ReceivedOn <= to);

        var count = await incomes.CountAsync(ct);
        var total = await incomes.Where(i => !i.IsVoided).SumAsync(i => (decimal?)i.Amount, ct) ?? 0m;
        var rows = await incomes
            .OrderByDescending(i => i.ReceivedOn).ThenByDescending(i => i.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(IncomeReadExtensions.ToRow)
            .ToListAsync(ct);

        return new IncomeListDto([.. rows.Select(r => r.ToDto(caller))], count, page, pageSize, total.ToString("F2", CultureInfo.InvariantCulture));
    }
}
