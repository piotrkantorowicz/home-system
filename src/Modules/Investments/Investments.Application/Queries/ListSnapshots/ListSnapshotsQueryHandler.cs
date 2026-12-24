namespace Investments.Application.Queries.ListSnapshots;

using Investments.Application.Common;
using Investments.Application.Persistence;
using Investments.Domain.NetWorth;
using Investments.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Core.Pagination;
using Shared.Abstractions.Cqrs;

internal sealed class ListSnapshotsQueryHandler(InvestmentsAccessService access, IInvestmentsReadDbContext db)
    : IQueryHandler<ListSnapshotsQuery, PagedList<SnapshotDto>>
{
    private const int MaxPageSize = 100;

    public async Task<PagedList<SnapshotDto>> HandleAsync(ListSnapshotsQuery query, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(query.AuthSubject, ct);
        var walletId = WalletId.From(query.WalletId);
        var currency = await db.Wallets.AsNoTracking().VisibleTo(caller)
            .Where(w => w.Id == walletId)
            .Select(w => (WalletCurrency?)w.Currency)
            .FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Wallet", query.WalletId);

        var page = Math.Max(query.Page, 1);
        var pageSize = Math.Clamp(query.PageSize, 1, MaxPageSize);
        var history = db.BalanceSnapshots.AsNoTracking().Where(s => s.WalletId == walletId);
        if (query.To is { } to)
            history = history.Where(s => s.AsOf <= to);

        var total = await history.CountAsync(ct);
        // One extra row so the last item on the page still knows its previous balance.
        var rows = await history
            .OrderByDescending(s => s.AsOf)
            .Skip((page - 1) * pageSize).Take(pageSize + 1)
            .Select(s => new { s.AsOf, s.Amount, s.Note, s.RecordedByPersonId, s.RecordedByName, s.RecordedAt, s.UpdatedAt })
            .ToListAsync(ct);

        var rates = await db.LoadLatestRatesAsync([currency], ct);
        var flows = await db.LoadFlowsAsync([walletId], ct);
        var items = rows.Take(pageSize).Select((r, i) =>
        {
            var pln = rates.ToPlnAtLatest(r.Amount, currency);
            return new SnapshotDto(
                r.AsOf,
                WalletReadExtensions.Format(r.Amount),
                i + 1 < rows.Count ? WalletReadExtensions.Format(rows[i + 1].Amount) : null,
                r.Note,
                caller.NameOf(r.RecordedByPersonId) ?? r.RecordedByName,
                r.RecordedAt,
                r.UpdatedAt,
                WalletReadExtensions.Format(pln.Amount),
                FxRateDto.From(pln.Rate),
                pln.RateMissing,
                i + 1 < rows.Count
                    ? WalletReadExtensions.Format(NetWorthCalculator.ChangeExcludingFlows(
                        new(walletId, rows[i + 1].AsOf, rows[i + 1].Amount), new(walletId, r.AsOf, r.Amount), flows[walletId]))
                    : null);
        }).ToList();

        return new PagedList<SnapshotDto>(items, total, page, pageSize);
    }
}
