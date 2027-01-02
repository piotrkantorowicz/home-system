namespace Budget.Application.Queries.GetIncome;

using System.Globalization;
using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Domain.Entities;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class GetIncomeQueryHandler(BudgetAccessService access, IBudgetReadDbContext db) : IQueryHandler<GetIncomeQuery, IncomeDto>
{
    public async Task<IncomeDto> HandleAsync(GetIncomeQuery query, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(query.AuthSubject, ct);
        var id = IncomeId.From(query.Id);

        var row = await db.IncomesVisibleTo(caller).Where(i => i.Id == id).Select(IncomeReadExtensions.ToRow).FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Income", query.Id);
        var revisions = await db.IncomeRevisions.AsNoTracking()
            .Where(r => r.IncomeId == id)
            .OrderBy(r => r.RevisionNumber)
            .ToListAsync(ct);

        return row.ToDto(caller) with { History = [.. revisions.Select(ToDto)] };
    }

    private static IncomeRevisionDto ToDto(IncomeRevision r) => new(
        r.RevisionNumber, r.Operation, r.ActorPersonId, r.ActorDisplayName, r.Reason, r.CreatedAt,
        r.Snapshot.Amount.ToString("F2", CultureInfo.InvariantCulture), r.Snapshot.ReceivedOn, r.Snapshot.Source, r.Snapshot.Note, r.Snapshot.IsVoided);
}
