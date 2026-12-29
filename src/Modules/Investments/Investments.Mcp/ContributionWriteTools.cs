namespace Investments.Mcp;

using System.ComponentModel;
using Investments.Application.Commands.DeleteContribution;
using Investments.Application.Commands.RecordContribution;
using Investments.Application.Commands.UpdateContribution;
using Investments.Application.Queries.ListContributions;
using Microsoft.AspNetCore.Authorization;
using ModelContextProtocol.Server;
using Shared.Abstractions.Cqrs;
using Shared.Infrastructure.Web;

/// <summary>
/// Deposits and withdrawals through the same commands as REST. Several per date are allowed, so a
/// recorded contribution is never merged with another. The operation key is the command's
/// <c>ClientRequestId</c>, so a retry returns the original entry.
/// </summary>
[McpServerToolType]
[Authorize(Policy = InvestmentsMcp.WriteScope)]
internal sealed class ContributionWriteTools
{
    [McpServerTool(Name = "record_contribution", ReadOnly = false, Destructive = false, Idempotent = true, OpenWorld = false)]
    [Description("Records money put into (Deposit) or taken out of (Withdrawal) a wallet; their net sum is the wallet's invested capital in get_net_worth. Idempotent per operationKey: repeat the same call with the same key after a lost response and you get the entry that was saved, never a duplicate. An entry deleted since then is recorded again.")]
    public static Task<ContributionDto> RecordContribution(
        McpToolUser user,
        ICommandDispatcher commands,
        [Description("Idempotency key: a fresh GUID per deposit or withdrawal, reused only when retrying that same call.")] Guid operationKey,
        [Description("Wallet id from list_wallets; not archived.")] Guid walletId,
        [Description("When the money moved, yyyy-MM-dd; not in the future.")] DateOnly date,
        [Description("Deposit or Withdrawal.")] string direction,
        [Description("Amount in the wallet's currency as a decimal string, e.g. \"500.00\": greater than zero, at most two decimals.")] string amount,
        [Description("Optional note, at most 200 characters.")] string? note = null,
        CancellationToken ct = default)
        => McpErrors.AsToolErrorsAsync(async () =>
        {
            var result = await commands.SendAsync<RecordContributionCommand, RecordContributionResult>(
                new RecordContributionCommand(user.AuthSubject(), OperationKey.Require(operationKey), walletId, date, direction, amount, note), ct);
            return result.Contribution;
        });

    [McpServerTool(Name = "update_contribution", ReadOnly = false, Destructive = false, Idempotent = true, OpenWorld = false)]
    [Description("Corrects a deposit or withdrawal: its date, direction, amount and note. Send date, direction and amount, also those that stay the same, and the version from list_contributions. A version conflict means it changed since: call list_contributions and decide again.")]
    public static Task<ContributionDto> UpdateContribution(
        McpToolUser user,
        ICommandDispatcher commands,
        [Description("Wallet id from list_wallets.")] Guid walletId,
        [Description("Contribution id from list_contributions.")] Guid contributionId,
        [Description("When the money moved, yyyy-MM-dd; not in the future.")] DateOnly date,
        [Description("Deposit or Withdrawal.")] string direction,
        [Description("Amount in the wallet's currency as a decimal string, e.g. \"500.00\": greater than zero, at most two decimals.")] string amount,
        [Description("The contribution's version from list_contributions.")] uint version,
        [Description("Note, at most 200 characters; left out keeps the current one, an empty text clears it.")] string? note = null,
        CancellationToken ct = default)
        => McpErrors.AsToolErrorsAsync(() => commands.SendAsync<UpdateContributionCommand, ContributionDto>(
            new UpdateContributionCommand(user.AuthSubject(), walletId, contributionId, date, direction, amount, note, version), ct));

    [McpServerTool(Name = "delete_contribution", ReadOnly = false, Destructive = true, Idempotent = true, OpenWorld = false)]
    [Description("Deletes one deposit or withdrawal. Cannot be undone. Fails when it no longer exists, so a repeat reports it as already gone.")]
    public static Task<string> DeleteContribution(
        McpToolUser user,
        ICommandDispatcher commands,
        [Description("Wallet id from list_wallets.")] Guid walletId,
        [Description("Contribution id from list_contributions.")] Guid contributionId,
        CancellationToken ct = default)
        => McpErrors.AsToolErrorsAsync(async () =>
        {
            await commands.SendAsync(new DeleteContributionCommand(user.AuthSubject(), walletId, contributionId), ct);
            return "Deleted the contribution.";
        });
}
