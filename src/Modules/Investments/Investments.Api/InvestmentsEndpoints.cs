namespace Investments.Api;

using System.Security.Claims;
using System.Text.Json.Serialization;
using Investments.Application.Commands.ArchiveWallet;
using Investments.Application.Commands.CreateWallet;
using Investments.Application.Commands.DeleteContribution;
using Investments.Application.Commands.DeleteSnapshot;
using Investments.Application.Commands.DeleteWallet;
using Investments.Application.Commands.RecordCheckIn;
using Investments.Application.Commands.RecordContribution;
using Investments.Application.Commands.RecordSnapshot;
using Investments.Application.Commands.RestoreWallet;
using Investments.Application.Commands.UpdateContribution;
using Investments.Application.Commands.UpdateWallet;
using Investments.Application.Queries.GetNetWorth;
using Investments.Application.Queries.GetNetWorthHistory;
using Investments.Application.Queries.GetWallet;
using Investments.Application.Queries.ListContributions;
using Investments.Application.Queries.ListSnapshots;
using Investments.Application.Queries.ListWallets;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Shared.Abstractions.Core.Pagination;
using Shared.Abstractions.Cqrs;

internal static class InvestmentsEndpoints
{
    internal static IEndpointRouteBuilder MapInvestmentsEndpointsGroup(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/investments")
            .RequireAuthorization()
            .WithTags("Investments");

        group.MapGet("/wallets", ListWallets)
            .WithName("ListInvestmentWallets")
            .WithSummary("Page the wallets the caller may see; archived ones only with includeArchived=true");
        group.MapPost("/wallets", CreateWallet)
            .WithName("CreateInvestmentWallet")
            .WithSummary("Create a wallet for the caller or a managed member");
        group.MapGet("/wallets/{id:guid}", GetWallet)
            .WithName("GetInvestmentWallet")
            .WithSummary("Get one visible wallet");
        group.MapPut("/wallets/{id:guid}", UpdateWallet)
            .WithName("UpdateInvestmentWallet")
            .WithSummary("Rename, change visibility and/or correct institution and kind with the expected version; owner and currency cannot change");
        group.MapDelete("/wallets/{id:guid}", DeleteWallet)
            .WithName("DeleteInvestmentWallet")
            .WithSummary("Remove a wallet that has no balances, deposits or withdrawals; its owner or an adult managing them");
        group.MapPost("/wallets/{id:guid}/archive", ArchiveWallet)
            .WithName("ArchiveInvestmentWallet")
            .WithSummary("Hide a wallet from active lists and totals; history stays");
        group.MapPost("/wallets/{id:guid}/restore", RestoreWallet)
            .WithName("RestoreInvestmentWallet")
            .WithSummary("Make an archived wallet active again");

        group.MapGet("/wallets/{id:guid}/snapshots", ListSnapshots)
            .WithName("ListInvestmentSnapshots")
            .WithSummary("Page a visible wallet's balances, newest first, each with the previous balance; to (YYYY-MM-DD) leaves out later dates");
        group.MapPut("/wallets/{id:guid}/snapshots/{asOf}", RecordSnapshot)
            .WithName("RecordInvestmentSnapshot")
            .WithSummary("Record a wallet's balance for a date (YYYY-MM-DD); the same date replaces the amount, and the note when one is sent");
        group.MapDelete("/wallets/{id:guid}/snapshots/{asOf}", DeleteSnapshot)
            .WithName("DeleteInvestmentSnapshot")
            .WithSummary("Remove a wallet's balance for a date");

        group.MapGet("/wallets/{id:guid}/contributions", ListContributions)
            .WithName("ListInvestmentContributions")
            .WithSummary("Page a visible wallet's deposits and withdrawals, newest first");
        group.MapPost("/wallets/{id:guid}/contributions", RecordContribution)
            .WithName("RecordInvestmentContribution")
            .WithSummary("Record money put into (Deposit) or taken out of (Withdrawal) a wallet");
        group.MapPut("/wallets/{id:guid}/contributions/{contributionId:guid}", UpdateContribution)
            .WithName("UpdateInvestmentContribution")
            .WithSummary("Correct a deposit or withdrawal with the expected version; also on an archived wallet");
        group.MapDelete("/wallets/{id:guid}/contributions/{contributionId:guid}", DeleteContribution)
            .WithName("DeleteInvestmentContribution")
            .WithSummary("Remove a deposit or withdrawal");

        group.MapPut("/snapshots", RecordCheckIn)
            .WithName("RecordInvestmentsCheckIn")
            .WithSummary("Record balances for several wallets on one date, all or nothing; any invalid entry is a 422 naming the wallet ids");
        group.MapGet("/net-worth", GetNetWorth)
            .WithName("GetInvestmentsNetWorth")
            .WithSummary("Net worth in PLN on a date (default today) for scope household or mine, with breakdowns and rates used");
        group.MapGet("/net-worth/history", GetNetWorthHistory)
            .WithName("GetInvestmentsNetWorthHistory")
            .WithSummary("Month-end net worth in PLN over [from, to] (default the last 12 months, at most 10 years), plus to itself");

        // Catch-all so the whole prefix answers 401 to anonymous callers and 404 to signed-in ones
        // for routes that do not exist; real endpoints always win over a fallback.
        group.MapFallback(() => TypedResults.NotFound())
            .ExcludeFromDescription();

        return app;
    }

    private static async Task<Ok<PagedList<WalletDto>>> ListWallets(
        ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 50, [FromQuery] bool includeArchived = false)
        => TypedResults.Ok(await dispatcher.SendAsync<ListWalletsQuery, PagedList<WalletDto>>(
            new ListWalletsQuery(Sub(user), page, pageSize, includeArchived), ct));

    private static async Task<Ok<WalletDto>> GetWallet(
        Guid id, ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<GetWalletQuery, WalletDto>(new GetWalletQuery(Sub(user), id), ct));

    private static async Task<Created<WalletDto>> CreateWallet(
        CreateWalletRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        var wallet = await dispatcher.SendAsync<CreateWalletCommand, WalletDto>(
            new CreateWalletCommand(
                Sub(user), request.Name, request.Institution, request.Kind, request.Currency, request.Visibility, request.OwnerPersonId), ct);
        return TypedResults.Created($"/api/investments/wallets/{wallet.Id}", wallet);
    }

    private static async Task<Ok<WalletDto>> UpdateWallet(
        Guid id, UpdateWalletRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<UpdateWalletCommand, WalletDto>(
            new UpdateWalletCommand(
                Sub(user), id, request.Name, request.Visibility, request.Version, request.Institution, request.Kind), ct));

    private static async Task<NoContent> DeleteWallet(
        Guid id, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        await dispatcher.SendAsync(new DeleteWalletCommand(Sub(user), id), ct);
        return TypedResults.NoContent();
    }

    private static async Task<Ok<WalletDto>> ArchiveWallet(
        Guid id, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<ArchiveWalletCommand, WalletDto>(new ArchiveWalletCommand(Sub(user), id), ct));

    private static async Task<Ok<WalletDto>> RestoreWallet(
        Guid id, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<RestoreWalletCommand, WalletDto>(new RestoreWalletCommand(Sub(user), id), ct));

    private static async Task<Ok<PagedList<SnapshotDto>>> ListSnapshots(
        Guid id, ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] DateOnly? to = null)
        => TypedResults.Ok(await dispatcher.SendAsync<ListSnapshotsQuery, PagedList<SnapshotDto>>(
            new ListSnapshotsQuery(Sub(user), id, page, pageSize, to), ct));

    private static async Task<Results<Created<RecordSnapshotResult>, Ok<RecordSnapshotResult>>> RecordSnapshot(
        Guid id, DateOnly asOf, RecordSnapshotRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        var result = await dispatcher.SendAsync<RecordSnapshotCommand, RecordSnapshotResult>(
            new RecordSnapshotCommand(Sub(user), id, asOf, request.Amount, request.Note), ct);

        return result.Created
            ? TypedResults.Created($"/api/investments/wallets/{id}/snapshots/{asOf:yyyy-MM-dd}", result)
            : TypedResults.Ok(result);
    }

    private static async Task<NoContent> DeleteSnapshot(
        Guid id, DateOnly asOf, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        await dispatcher.SendAsync(new DeleteSnapshotCommand(Sub(user), id, asOf), ct);
        return TypedResults.NoContent();
    }

    private static async Task<Ok<PagedList<ContributionDto>>> ListContributions(
        Guid id, ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => TypedResults.Ok(await dispatcher.SendAsync<ListContributionsQuery, PagedList<ContributionDto>>(
            new ListContributionsQuery(Sub(user), id, page, pageSize), ct));

    private static async Task<Results<Created<ContributionDto>, Ok<ContributionDto>>> RecordContribution(
        Guid id, RecordContributionRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        var (contribution, created) = await dispatcher.SendAsync<RecordContributionCommand, RecordContributionResult>(
            new RecordContributionCommand(
                Sub(user), request.ClientRequestId, id, request.Date, request.Direction, request.Amount, request.Note), ct);

        return created
            ? TypedResults.Created($"/api/investments/wallets/{id}/contributions/{contribution.Id}", contribution)
            : TypedResults.Ok(contribution);
    }

    private static async Task<Ok<ContributionDto>> UpdateContribution(
        Guid id, Guid contributionId, UpdateContributionRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher,
        CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<UpdateContributionCommand, ContributionDto>(
            new UpdateContributionCommand(
                Sub(user), id, contributionId, request.Date, request.Direction, request.Amount, request.Note, request.Version), ct));

    private static async Task<NoContent> DeleteContribution(
        Guid id, Guid contributionId, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        await dispatcher.SendAsync(new DeleteContributionCommand(Sub(user), id, contributionId), ct);
        return TypedResults.NoContent();
    }

    private static async Task<Ok<RecordCheckInResult>> RecordCheckIn(
        RecordCheckInRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<RecordCheckInCommand, RecordCheckInResult>(
            new RecordCheckInCommand(
                Sub(user), request.AsOf, [.. (request.Entries ?? []).Select(e => new CheckInEntry(e.WalletId, e.Amount, e.Note))]), ct));

    private static async Task<Ok<NetWorthDto>> GetNetWorth(
        ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct,
        [FromQuery] DateOnly? asOf = null, [FromQuery] string? scope = null)
        => TypedResults.Ok(await dispatcher.SendAsync<GetNetWorthQuery, NetWorthDto>(new GetNetWorthQuery(Sub(user), asOf, scope), ct));

    private static async Task<Ok<NetWorthHistoryDto>> GetNetWorthHistory(
        ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct,
        [FromQuery] DateOnly? from = null, [FromQuery] DateOnly? to = null, [FromQuery] string? scope = null)
        => TypedResults.Ok(await dispatcher.SendAsync<GetNetWorthHistoryQuery, NetWorthHistoryDto>(
            new GetNetWorthHistoryQuery(Sub(user), from, to, scope), ct));

    private static string Sub(ClaimsPrincipal user)
        => user.FindFirstValue(ClaimTypes.NameIdentifier) ?? user.FindFirstValue("sub")
           ?? throw new UnauthorizedAccessException("Missing subject claim.");
}

/// <summary>
/// Body of <c>POST /api/investments/wallets</c>. Unknown members are rejected with 400: the server
/// decides who is acting.
/// </summary>
/// <param name="Name">Display name, 1–80 characters.</param>
/// <param name="Institution"><c>XTB</c>, <c>Saxo</c>, <c>Bossa</c>, <c>MBank</c>, <c>PKOBP</c>, <c>Allianz</c> or <c>Other</c>.</param>
/// <param name="Kind"><c>Brokerage</c>, <c>IKE</c>, <c>IKZE</c>, <c>PPK</c>, <c>TreasuryBonds</c>, <c>Savings</c> or <c>Cash</c>.</param>
/// <param name="Currency"><c>PLN</c>, <c>EUR</c> or <c>USD</c>.</param>
/// <param name="Visibility"><c>Shared</c> or <c>Private</c>.</param>
/// <param name="OwnerPersonId">The caller (default) or a managed member.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record CreateWalletRequest(
    string Name, string Institution, string Kind, string Currency, string Visibility, Guid? OwnerPersonId);

/// <summary>Body of <c>PUT /api/investments/wallets/{id}</c>; owner and currency cannot be sent.</summary>
/// <param name="Name">New display name.</param>
/// <param name="Visibility"><c>Shared</c> or <c>Private</c>.</param>
/// <param name="Version">The version the client last saw.</param>
/// <param name="Institution">As on creation; omit it to keep the saved one.</param>
/// <param name="Kind">As on creation; omit it to keep the saved one.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record UpdateWalletRequest(
    string Name, string Visibility, uint Version, string? Institution = null, string? Kind = null);

/// <summary>Body of <c>PUT /api/investments/wallets/{id}/snapshots/{asOf}</c>.</summary>
/// <param name="Amount">Decimal string, not negative, at most two decimals, e.g. <c>"12450.10"</c>.</param>
/// <param name="Note">Note, at most 200 characters; omit it to keep the saved one, send an empty string to clear it.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record RecordSnapshotRequest(string Amount, string? Note);

/// <summary>Body of <c>POST /api/investments/wallets/{id}/contributions</c>.</summary>
/// <param name="ClientRequestId">Idempotency key: the same one when sending the same entry again, which then returns what was saved.</param>
/// <param name="Date">When the money moved, <c>YYYY-MM-DD</c>; not in the future.</param>
/// <param name="Direction"><c>Deposit</c> or <c>Withdrawal</c>.</param>
/// <param name="Amount">Decimal string, greater than zero, at most two decimals, e.g. <c>"500.00"</c>.</param>
/// <param name="Note">Optional note, at most 200 characters.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record RecordContributionRequest(
    Guid ClientRequestId, DateOnly Date, string Direction, string Amount, string? Note);

/// <summary>Body of <c>PUT /api/investments/wallets/{id}/contributions/{contributionId}</c>.</summary>
/// <param name="Date">When the money moved, <c>YYYY-MM-DD</c>; not in the future.</param>
/// <param name="Direction"><c>Deposit</c> or <c>Withdrawal</c>.</param>
/// <param name="Amount">Decimal string, greater than zero, at most two decimals, e.g. <c>"500.00"</c>.</param>
/// <param name="Note">Note, at most 200 characters; omit it to keep the saved one, send an empty string to clear it.</param>
/// <param name="Version">The version the client last saw.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record UpdateContributionRequest(DateOnly Date, string Direction, string Amount, string? Note, uint Version);

/// <summary>Body of <c>PUT /api/investments/snapshots</c> (monthly check-in).</summary>
/// <param name="AsOf">The date for every entry, <c>YYYY-MM-DD</c>.</param>
/// <param name="Entries">One per wallet being updated; at most 100.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record RecordCheckInRequest(DateOnly? AsOf, IReadOnlyList<CheckInEntryRequest>? Entries);

/// <summary>One entry of a check-in.</summary>
/// <param name="WalletId">The wallet.</param>
/// <param name="Amount">Decimal string, not negative, at most two decimals.</param>
/// <param name="Note">Note, at most 200 characters; omit it to keep the saved one, send an empty string to clear it.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record CheckInEntryRequest(Guid WalletId, string Amount, string? Note);
