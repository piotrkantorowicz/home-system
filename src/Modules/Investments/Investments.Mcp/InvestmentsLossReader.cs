namespace Investments.Mcp;

using System.Text.Json;
using Investments.Application.Queries.GetWallet;
using Investments.Application.Queries.ListContributions;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Core.Pagination;
using Shared.Abstractions.Cqrs;
using Shared.Infrastructure.Web;

/// <summary>The deposit or withdrawal that <c>delete_contribution</c> removes for good.</summary>
/// <param name="user">The caller bound to this call.</param>
/// <param name="queries">Reads the wallet with the caller's access.</param>
internal sealed class InvestmentsLossReader(McpToolUser user, IQueryDispatcher queries) : IToolLossReader
{
    private const int PageSize = 100;

    public IReadOnlyCollection<string> Tools { get; } = ["delete_contribution"];

    public async Task<ToolLoss> ReadAsync(string tool, IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        Guid walletId = arguments["walletId"].GetGuid();
        ContributionDto contribution = await FindAsync(walletId, arguments["contributionId"].GetGuid(), ct);
        WalletDto wallet = await queries.SendAsync<GetWalletQuery, WalletDto>(new GetWalletQuery(user.AuthSubject(), walletId), ct);

        Dictionary<string, object> values = new()
        {
            ["date"] = contribution.Date,
            ["direction"] = contribution.Direction,
            ["amount"] = $"{contribution.Amount} {wallet.Currency}",
        };
        if (!string.IsNullOrWhiteSpace(contribution.Note))
            values["note"] = contribution.Note;
        return new ToolLoss(ToolLoss.Deleted, values);
    }

    // ponytail: pages through the wallet, as no query reads one contribution; add one if wallets grow to thousands.
    private async Task<ContributionDto> FindAsync(Guid walletId, Guid id, CancellationToken ct)
    {
        var page = 0;
        PagedList<ContributionDto> found;
        do
        {
            page++;
            found = await queries.SendAsync<ListContributionsQuery, PagedList<ContributionDto>>(
                new ListContributionsQuery(user.AuthSubject(), walletId, page, PageSize), ct);
            if (found.Items.FirstOrDefault(c => c.Id == id) is { } contribution)
                return contribution;
        }
        while (found.Items.Count == PageSize);

        throw new NotFoundException("Contribution", id);
    }
}
