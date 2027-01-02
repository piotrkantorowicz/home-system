namespace Budget.Application.Queries.GetExpense;

using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class GetExpenseQueryHandler(BudgetAccessService access, IBudgetReadDbContext db)
    : IQueryHandler<GetExpenseQuery, ExpenseDto>
{
    public async Task<ExpenseDto> HandleAsync(GetExpenseQuery query, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(query.AuthSubject, ct);
        var id = ExpenseId.From(query.Id);

        var row = await db.VisibleTo(caller).Where(e => e.Id == id).Select(ExpenseReadExtensions.ToRow).FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Expense", query.Id);

        var revisions = await db.ExpenseRevisions.AsNoTracking()
            .Where(r => r.ExpenseId == id)
            .OrderBy(r => r.RevisionNumber)
            .ToListAsync(ct);

        var refunds = await db.Refunds.AsNoTracking()
            .Where(r => r.ExpenseId == id)
            .OrderBy(r => r.ReceivedOn).ThenBy(r => r.Id)
            .AsSplitQuery()
            .ToListAsync(ct);

        return row.ToDto(caller) with
        {
            Refunds = [.. refunds.Select(r => ToDto(r, caller))],
            History = [.. revisions.Select(ToDto)],
        };
    }

    private static RefundDto ToDto(Domain.Entities.Refund r, BudgetCaller caller)
    {
        string Name(Guid id, string stored) => caller.FindMember(id)?.DisplayName ?? stored;

        return new RefundDto(
            r.Id.Value, r.Amount.ToString("F2", System.Globalization.CultureInfo.InvariantCulture), r.ReceivedOn, r.Note,
            [.. r.Shares.OrderBy(s => s.PersonId).Select(s => new ExpenseShareDto(
                s.PersonId, Name(s.PersonId, s.PersonDisplayName), s.Amount.ToString("F2", System.Globalization.CultureInfo.InvariantCulture)))],
            ExpenseReadExtensions.ToLines("", r.Amount, [.. r.CategoryLines.Select(l => new LineRow(l.Category.Value, l.Amount))]),
            r.AddedByPersonId, Name(r.AddedByPersonId, r.AddedByDisplayName), r.CreatedAt, r.Revision, r.IsVoided, r.VoidReason,
            r.VoidedByPersonId is { } voider ? Name(voider, r.VoidedByDisplayName ?? "") : null, r.VoidedAt);
    }

    private static ExpenseRevisionDto ToDto(Budget.Domain.Entities.ExpenseRevision r)
    {
        var s = r.Snapshot;
        return new ExpenseRevisionDto(
            r.RevisionNumber, r.Operation, r.ActorPersonId, r.ActorDisplayName, r.Reason, r.CreatedAt,
            new ExpenseSnapshotDto(
                r.Request.AccountId, s.Amount.ToString("F2", System.Globalization.CultureInfo.InvariantCulture), s.ResolveCategory().Value, s.OccurredOn, s.Description,
                s.FundingSource.ToString(), s.PaidByPersonId, s.PaidByDisplayName, s.AddedByPersonId, s.AddedByDisplayName, s.IsVoided,
                [.. s.Shares.Select(x => new ExpenseShareDto(
                    x.PersonId, x.PersonDisplayName, x.Amount.ToString("F2", System.Globalization.CultureInfo.InvariantCulture)))],
                s.Merchant,
                ExpenseReadExtensions.ToLines(
                    s.ResolveCategory().Value, s.Amount, [.. (s.Lines ?? []).Select(l => new LineRow(l.CategoryCode, l.Amount))])));
    }
}
