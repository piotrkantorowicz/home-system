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
    public IReadOnlyCollection<string> Tools { get; } = ["delete_contribution"];

    public async Task<ToolLoss> ReadAsync(string tool, IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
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
        return new ToolLoss(ToolLoss.Deleted, values);
    }
}
