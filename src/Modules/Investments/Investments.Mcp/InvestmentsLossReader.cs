namespace Investments.Mcp;

using System.Text.Json;
using Investments.Application.Commands.RecordCheckIn;
using Investments.Application.Queries.GetWallet;
using Investments.Application.Queries.ListBalancesOnDate;
using Investments.Application.Queries.ListContributions;
using Investments.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Core.Pagination;
using Shared.Abstractions.Cqrs;
using Shared.Infrastructure.Web;

/// <summary>The wallet, deposit, withdrawal or balance that a delete removes for good, and the saved values that a change overwrites.</summary>
/// <param name="user">The caller bound to this call.</param>
/// <param name="queries">Reads the wallets with the caller's access.</param>
internal sealed class InvestmentsLossReader(McpToolUser user, IQueryDispatcher queries) : IToolLossReader
{
    public IReadOnlyCollection<string> Tools { get; } =
    [
        "update_wallet", "delete_wallet", "update_contribution", "delete_contribution",
        "delete_snapshot", "record_snapshot", "record_check_in",
    ];

    public async Task<ToolLoss> ReadAsync(string tool, IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct) => tool switch
    {
        "update_wallet" => new(ToolLoss.Replaced, OverwrittenWallet(await WalletAsync(arguments, ct), arguments)),
        "delete_wallet" => new(ToolLoss.Deleted, WholeWallet(await WalletAsync(arguments, ct))),
        "update_contribution" => new(ToolLoss.Replaced, OverwrittenContribution(await ContributionAsync(arguments, ct), arguments)),
        "delete_contribution" => new(ToolLoss.Deleted, await ContributionAsync(arguments, ct)),
        "delete_snapshot" => new(ToolLoss.Deleted, await BalanceAsync(arguments, ct)),
        "record_snapshot" => new(ToolLoss.Replaced, await OverwrittenBalanceAsync(arguments, ct)),
        "record_check_in" => new(ToolLoss.Replaced, await OverwrittenBalancesAsync(arguments, ct)),
        _ => throw new ArgumentOutOfRangeException(nameof(tool), tool, "Not a tool of this reader."),
    };

    private Task<WalletDto> WalletAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
        => queries.SendAsync<GetWalletQuery, WalletDto>(new GetWalletQuery(user.AuthSubject(), arguments["walletId"].GetGuid()), ct);

    private static Dictionary<string, object> WholeWallet(WalletDto wallet) => new()
    {
        ["name"] = wallet.Name,
        ["visibility"] = wallet.Visibility,
        ["institution"] = wallet.Institution,
        ["kind"] = wallet.Kind,
        ["currency"] = wallet.Currency,
    };

    // As UpdateWalletCommandHandler: an institution or kind that is left out is kept.
    private static Dictionary<string, object> OverwrittenWallet(WalletDto wallet, IReadOnlyDictionary<string, JsonElement> arguments)
    {
        Dictionary<string, object> values = [];
        if (Text(arguments, "name")?.Trim() != wallet.Name)
            values["name"] = wallet.Name;
        if (IsOtherCode(arguments, "visibility", wallet.Visibility))
            values["visibility"] = wallet.Visibility;
        if (IsOtherCode(arguments, "institution", wallet.Institution))
            values["institution"] = wallet.Institution;
        if (IsOtherCode(arguments, "kind", wallet.Kind))
            values["kind"] = wallet.Kind;
        return values;
    }

    // As Contribution.Correct: a note that is left out is kept, an empty one clears it.
    private static Dictionary<string, object> OverwrittenContribution(
        Dictionary<string, object> saved, IReadOnlyDictionary<string, JsonElement> arguments)
    {
        if (arguments["date"].Deserialize<DateOnly>().Equals(saved["date"]))
            saved.Remove("date");
        if (!IsOtherCode(arguments, "direction", (string)saved["direction"]))
            saved.Remove("direction");
        if (Money.TryParse(Text(arguments, "amount"), out Money amount) && ((string)saved["amount"]).StartsWith($"{amount} ", StringComparison.Ordinal))
            saved.Remove("amount");
        if (saved.TryGetValue("note", out object? note) && (Text(arguments, "note") is not { } sent || sent.Trim() == (string)note))
            saved.Remove("note");
        return saved;
    }

    // The tools ignore case and outer spaces in a code.
    private static bool IsOtherCode(IReadOnlyDictionary<string, JsonElement> arguments, string name, string saved)
        => Text(arguments, name) is { } sent && !string.Equals(sent.Trim(), saved, StringComparison.OrdinalIgnoreCase);

    private static string? Text(IReadOnlyDictionary<string, JsonElement> arguments, string name)
        => arguments.TryGetValue(name, out JsonElement value) ? value.GetString() : null;

    private async Task<Dictionary<string, object>> ContributionAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        Guid walletId = arguments["walletId"].GetGuid();
        Guid contributionId = arguments["contributionId"].GetGuid();
        PagedList<ContributionDto> found = await queries.SendAsync<ListContributionsQuery, PagedList<ContributionDto>>(
            new ListContributionsQuery(user.AuthSubject(), walletId, ContributionId: contributionId), ct);
        ContributionDto contribution = found.Items.SingleOrDefault() ?? throw new NotFoundException("Contribution", contributionId);
        WalletDto wallet = await queries.SendAsync<GetWalletQuery, WalletDto>(new GetWalletQuery(user.AuthSubject(), walletId), ct);

        Dictionary<string, object> values = new()
        {
            ["date"] = contribution.Date,
            ["direction"] = contribution.Direction,
            ["amount"] = $"{contribution.Amount} {wallet.Currency}",
        };
        if (!string.IsNullOrWhiteSpace(contribution.Note))
            values["note"] = contribution.Note;
        return values;
    }

    private async Task<Dictionary<string, object>> BalanceAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        Guid walletId = arguments["walletId"].GetGuid();
        BalanceOnDateDto saved = (await SavedAsync(arguments, [walletId], ct)).SingleOrDefault()
            ?? throw new NotFoundException("Balance", walletId);
        return Values(saved, amount: true, note: true);
    }

    private async Task<Dictionary<string, object>> OverwrittenBalanceAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        var sent = new CheckInEntry(
            arguments["walletId"].GetGuid(),
            arguments["amount"].GetString()!,
            Text(arguments, "note"));
        BalanceOnDateDto? saved = (await SavedAsync(arguments, [sent.WalletId], ct)).SingleOrDefault();
        return saved is null ? [] : Overwritten(saved, sent);
    }

    private async Task<Dictionary<string, object>> OverwrittenBalancesAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        CheckInEntry[] sent = arguments["entries"].Deserialize<CheckInEntry[]>(JsonSerializerOptions.Web)!;
        Dictionary<Guid, BalanceOnDateDto> saved = (await SavedAsync(arguments, [.. sent.Select(entry => entry.WalletId)], ct))
            .ToDictionary(balance => balance.WalletId);

        List<Dictionary<string, object>> entries = [];
        foreach (CheckInEntry entry in sent)
        {
            if (saved.TryGetValue(entry.WalletId, out BalanceOnDateDto? balance) && Overwritten(balance, entry) is { Count: > 0 } values)
                entries.Add(new([new("walletId", balance.WalletName), .. values]));
        }

        return entries.Count == 0 ? [] : new() { ["entries"] = entries };
    }

    private Task<IReadOnlyList<BalanceOnDateDto>> SavedAsync(
        IReadOnlyDictionary<string, JsonElement> arguments, IReadOnlyCollection<Guid> walletIds, CancellationToken ct)
        => queries.SendAsync<ListBalancesOnDateQuery, IReadOnlyList<BalanceOnDateDto>>(
            new ListBalancesOnDateQuery(user.AuthSubject(), walletIds, arguments["asOf"].Deserialize<DateOnly>()), ct);

    // As BalanceSnapshot.Correct: a note that is left out is kept, an empty one clears it.
    private static Dictionary<string, object> Overwritten(BalanceOnDateDto saved, CheckInEntry sent)
        => Values(
            saved,
            amount: !Money.TryParse(sent.Amount, out Money amount) || amount.ToString() != saved.Amount,
            note: sent.Note is not null && sent.Note.Trim() != saved.Note);

    private static Dictionary<string, object> Values(BalanceOnDateDto saved, bool amount, bool note)
    {
        Dictionary<string, object> values = [];
        if (amount)
            values["amount"] = $"{saved.Amount} {saved.Currency}";
        if (note && saved.Note is not null)
            values["note"] = saved.Note;
        return values;
    }
}
