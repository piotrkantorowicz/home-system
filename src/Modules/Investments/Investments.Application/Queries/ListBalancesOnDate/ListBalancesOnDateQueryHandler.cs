namespace Investments.Application.Queries.ListBalancesOnDate;

using Investments.Application.Common;
using Investments.Application.Persistence;
using Investments.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class ListBalancesOnDateQueryHandler(InvestmentsAccessService access, IInvestmentsReadDbContext db)
    : IQueryHandler<ListBalancesOnDateQuery, IReadOnlyList<BalanceOnDateDto>>
{
    public async Task<IReadOnlyList<BalanceOnDateDto>> HandleAsync(ListBalancesOnDateQuery query, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(query.AuthSubject, ct);
        List<WalletId> ids = [.. query.WalletIds.Distinct().Select(WalletId.From)];
        var wallets = await db.Wallets.AsNoTracking().VisibleTo(caller)
            .Where(w => ids.Contains(w.Id))
            .Select(w => new { w.Id, w.Name, w.Currency })
            .ToDictionaryAsync(w => w.Id, ct);
        if (ids.Find(id => !wallets.ContainsKey(id)) is { } missing)
            throw new NotFoundException("Wallet", missing.Value);

        var balances = await db.BalanceSnapshots.AsNoTracking()
            .Where(s => s.AsOf == query.AsOf && ids.Contains(s.WalletId))
            .Select(s => new { s.WalletId, s.Amount, s.Note })
            .ToListAsync(ct);

        return [.. balances.Select(b => new BalanceOnDateDto(
            b.WalletId.Value, wallets[b.WalletId].Name, wallets[b.WalletId].Currency.ToString(), WalletReadExtensions.Format(b.Amount), b.Note))];
    }
}
