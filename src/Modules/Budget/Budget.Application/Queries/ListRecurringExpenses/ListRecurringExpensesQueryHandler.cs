namespace Budget.Application.Queries.ListRecurringExpenses;

using Budget.Application.Common;
using Budget.Application.Persistence;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

/// <summary>Handles <see cref="ListRecurringExpensesQuery"/>.</summary>
/// <param name="access">Resolves the caller.</param>
/// <param name="db">Read context.</param>
internal sealed class ListRecurringExpensesQueryHandler(BudgetAccessService access, IBudgetReadDbContext db)
    : IQueryHandler<ListRecurringExpensesQuery, IReadOnlyList<RecurringExpenseDto>>
{
    /// <inheritdoc />
    public async Task<IReadOnlyList<RecurringExpenseDto>> HandleAsync(ListRecurringExpensesQuery query, CancellationToken ct = default)
    {
        var shared = RecurringReadExtensions.ParseScope(nameof(ListRecurringExpensesQuery), query.Scope);
        var caller = await access.RequireAccessAsync(query.AuthSubject, ct);

        var rows = await db.RecurringInScope(caller, shared, query.OwnerPersonId)
            .OrderBy(r => r.StartsOn).ThenBy(r => r.Id)
            .Select(RecurringReadExtensions.ToRow)
            .ToListAsync(ct);
        return [.. rows.Select(r => r.ToDto(caller))];
    }
}
