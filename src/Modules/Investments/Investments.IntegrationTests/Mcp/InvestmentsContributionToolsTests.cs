namespace Investments.IntegrationTests.Mcp;

using System.Net.Http.Json;
using System.Text.Json;
using global::Investments.Application.Queries.ListContributions;
using global::Investments.Mcp;
using Investments.IntegrationTests.Infrastructure;
using ModelContextProtocol;
using ModelContextProtocol.Client;
using Shared.Abstractions.Core.Pagination;

/// <summary>#798 — contribution tools: same results as REST, other adults' private wallets stay out of reach, scope enforced.</summary>
public sealed class InvestmentsContributionToolsTests : IClassFixture<InvestmentsDatabaseFixture>
{
    private const string Scopes = $"{InvestmentsMcp.ReadScope} {InvestmentsMcp.WriteScope}";

    private readonly InvestmentsApiFactory _factory;
    private readonly InvestmentsScenario _scenario;
    private readonly InvestmentsMcpHost _mcp;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public InvestmentsContributionToolsTests(InvestmentsDatabaseFixture fixture)
    {
        _factory = fixture.Factory;
        _scenario = new InvestmentsScenario(_factory);
        _mcp = fixture.Mcp;
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<PagedList<ContributionDto>> ContributionsAsync(HttpClient client, Guid walletId)
        => (await client.GetFromJsonAsync<PagedList<ContributionDto>>($"/api/investments/wallets/{walletId}/contributions", Ct))!;

    /// <summary>A recorded deposit reads back over REST and through list_contributions.</summary>
    [Fact]
    public async Task RecordContribution_ReadsBackOverRestAndMcp()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Broker", "Shared");

        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);
        var recorded = await InvestmentsMcpHost.CallAsync(client, "record_contribution", new()
        {
            ["operationKey"] = Guid.CreateVersion7(),
            ["walletId"] = wallet.Id,
            ["date"] = "2026-09-01",
            ["direction"] = "Deposit",
            ["amount"] = "500",
            ["note"] = "payday",
        });
        var listed = await InvestmentsMcpHost.CallAsync(client, "list_contributions", new() { ["walletId"] = wallet.Id });

        var dto = JsonSerializer.Deserialize<ContributionDto>(recorded, JsonSerializerOptions.Web)!;
        (dto.Date, dto.Direction, dto.Amount, dto.Note).ShouldBe((new DateOnly(2026, 9, 1), "Deposit", "500.00", "payday"));
        (await ContributionsAsync(h.Owner, wallet.Id)).Items.ShouldHaveSingleItem().Id.ShouldBe(dto.Id);
        JsonSerializer.Deserialize<PagedList<ContributionDto>>(listed, JsonSerializerOptions.Web)!.Items.ShouldHaveSingleItem().Id.ShouldBe(dto.Id);
    }

    /// <summary>A repeated call with the same operation key returns the saved entry; other data or an all-zero key is an error.</summary>
    [Fact]
    public async Task RecordContribution_WithTheSameOperationKey_RecordsOnce()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Broker", "Shared");
        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);
        Dictionary<string, object?> Args(Guid key, string amount) => new()
        {
            ["operationKey"] = key,
            ["walletId"] = wallet.Id,
            ["date"] = "2026-09-01",
            ["direction"] = "Deposit",
            ["amount"] = amount,
        };
        var key = Guid.CreateVersion7();

        var first = await InvestmentsMcpHost.CallAsync(client, "record_contribution", Args(key, "500"));
        var again = await InvestmentsMcpHost.CallAsync(client, "record_contribution", Args(key, "500"));
        var changed = await InvestmentsMcpHost.CallExpectingErrorAsync(client, "record_contribution", Args(key, "501"));
        var empty = await InvestmentsMcpHost.CallExpectingErrorAsync(client, "record_contribution", Args(Guid.Empty, "500"));

        JsonSerializer.Deserialize<ContributionDto>(again, JsonSerializerOptions.Web)
            .ShouldBe(JsonSerializer.Deserialize<ContributionDto>(first, JsonSerializerOptions.Web));
        changed.ShouldContain("already used");
        empty.ShouldContain("operationKey is required");
        (await ContributionsAsync(h.Owner, wallet.Id)).TotalCount.ShouldBe(1);
    }

    /// <summary>Every field can be corrected; a note that is left out stays and an empty one is cleared.</summary>
    /// <param name="note">The note that is sent, or <see langword="null"/> to leave it out.</param>
    /// <param name="expected">The note afterwards.</param>
    [Theory]
    [InlineData(null, "payday")]
    [InlineData("", null)]
    [InlineData("bonus", "bonus")]
    public async Task UpdateContribution_CorrectsTheEntry(string? note, string? expected)
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Broker", "Shared");
        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);
        var recorded = await RecordAsync(client, wallet.Id);
        var args = Correction(wallet.Id, recorded, "499.99");
        if (note is not null)
            args["note"] = note;

        var updated = JsonSerializer.Deserialize<ContributionDto>(
            await InvestmentsMcpHost.CallAsync(client, "update_contribution", args), JsonSerializerOptions.Web)!;

        var stored = (await ContributionsAsync(h.Owner, wallet.Id)).Items.ShouldHaveSingleItem();
        stored.ShouldBe(updated);
        (stored.Id, stored.Date, stored.Direction, stored.Amount, stored.Note)
            .ShouldBe((recorded.Id, new DateOnly(2026, 8, 31), "Withdrawal", "499.99", expected));
    }

    /// <summary>A correction based on an old version is refused, and the newer values stay.</summary>
    [Fact]
    public async Task UpdateContribution_WithStaleVersion_IsRefused()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Broker", "Shared");
        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);
        var recorded = await RecordAsync(client, wallet.Id);
        await InvestmentsMcpHost.CallAsync(client, "update_contribution", Correction(wallet.Id, recorded, "1"));

        var stale = await InvestmentsMcpHost.CallExpectingErrorAsync(client, "update_contribution", Correction(wallet.Id, recorded, "2"));

        stale.ShouldContain("changed by someone else");
        (await ContributionsAsync(h.Owner, wallet.Id)).Items.ShouldHaveSingleItem().Amount.ShouldBe("1.00");
    }

    private static async Task<ContributionDto> RecordAsync(McpClient client, Guid walletId)
        => JsonSerializer.Deserialize<ContributionDto>(
            await InvestmentsMcpHost.CallAsync(client, "record_contribution", new()
            {
                ["operationKey"] = Guid.CreateVersion7(),
                ["walletId"] = walletId,
                ["date"] = "2026-09-01",
                ["direction"] = "Deposit",
                ["amount"] = "500",
                ["note"] = "payday",
            }),
            JsonSerializerOptions.Web)!;

    private static Dictionary<string, object?> Correction(Guid walletId, ContributionDto entry, string amount) => new()
    {
        ["walletId"] = walletId,
        ["contributionId"] = entry.Id,
        ["date"] = "2026-08-31",
        ["direction"] = "Withdrawal",
        ["amount"] = amount,
        ["version"] = entry.Version,
    };

    /// <summary>Deleting removes the contribution; a repeat reports it as gone.</summary>
    [Fact]
    public async Task DeleteContribution_WhenRepeated_ReportsNotFound()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Broker", "Shared");
        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);
        var recorded = JsonSerializer.Deserialize<ContributionDto>(
            await InvestmentsMcpHost.CallAsync(client, "record_contribution", new()
            {
                ["operationKey"] = Guid.CreateVersion7(),
                ["walletId"] = wallet.Id,
                ["date"] = "2026-09-01",
                ["direction"] = "Withdrawal",
                ["amount"] = "20",
            }),
            JsonSerializerOptions.Web)!;
        Dictionary<string, object?> args = new() { ["walletId"] = wallet.Id, ["contributionId"] = recorded.Id };

        await InvestmentsMcpHost.CallAsync(client, "delete_contribution", args);
        var repeat = await InvestmentsMcpHost.CallExpectingErrorAsync(client, "delete_contribution", args);

        (await ContributionsAsync(h.Owner, wallet.Id)).TotalCount.ShouldBe(0);
        repeat.ShouldContain("not found", Case.Insensitive);
    }

    /// <summary>Another adult's private wallet fails like a missing one for list, record, update and delete, and nothing changes.</summary>
    [Fact]
    public async Task ContributionTools_WithAnotherAdultsPrivateWallet_FailLikeMissing()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var theirs = await InvestmentsScenario.CreateWalletAsync(adult.Client, "Theirs", "Private");
        var stored = (await adult.Client.PostAsJsonAsync(
            $"/api/investments/wallets/{theirs.Id}/contributions", new { clientRequestId = Guid.CreateVersion7(), date = "2026-09-01", direction = "Deposit", amount = "99" }, Ct))
            .EnsureSuccessStatusCode();
        var theirEntry = (await stored.Content.ReadFromJsonAsync<ContributionDto>(Ct))!;
        var absent = Guid.CreateVersion7();

        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);
        async Task<string> MaskedErrorAsync(string tool, Guid walletId, Dictionary<string, object?> args)
        {
            args["walletId"] = walletId;
            var error = await InvestmentsMcpHost.CallExpectingErrorAsync(client, tool, args);
            return error.Replace(walletId.ToString(), "{id}", StringComparison.Ordinal);
        }

        Dictionary<string, object?> Record() => new() { ["operationKey"] = Guid.CreateVersion7(), ["date"] = "2026-09-01", ["direction"] = "Deposit", ["amount"] = "1" };
        Dictionary<string, object?> Delete() => new() { ["contributionId"] = theirEntry.Id };

        (await MaskedErrorAsync("list_contributions", theirs.Id, [])).ShouldBe(await MaskedErrorAsync("list_contributions", absent, []));
        (await MaskedErrorAsync("record_contribution", theirs.Id, Record())).ShouldBe(await MaskedErrorAsync("record_contribution", absent, Record()));
        (await MaskedErrorAsync("delete_contribution", theirs.Id, Delete())).ShouldBe(await MaskedErrorAsync("delete_contribution", absent, Delete()));
        (await MaskedErrorAsync("update_contribution", theirs.Id, Correction(theirs.Id, theirEntry, "1")))
            .ShouldBe(await MaskedErrorAsync("update_contribution", absent, Correction(absent, theirEntry, "1")));
        (await ContributionsAsync(adult.Client, theirs.Id)).Items.ShouldHaveSingleItem().ShouldBe(theirEntry);
    }

    /// <summary>A token with only the read scope lists contributions but neither lists nor runs the write tools.</summary>
    [Fact]
    public async Task WriteTools_WithoutWriteScope_AreHiddenAndRejected()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Broker", "Shared");

        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), InvestmentsMcp.ReadScope);
        var tools = await client.ListToolsAsync(cancellationToken: Ct);
        var call = await Should.ThrowAsync<McpProtocolException>(() => client.CallToolAsync(
            "record_contribution",
            new Dictionary<string, object?> { ["operationKey"] = Guid.CreateVersion7(), ["walletId"] = wallet.Id, ["date"] = "2026-09-01", ["direction"] = "Deposit", ["amount"] = "1" },
            cancellationToken: Ct).AsTask());

        tools.ShouldContain(t => t.Name == "list_contributions");
        tools.ShouldNotContain(t => t.Name == "record_contribution" || t.Name == "update_contribution" || t.Name == "delete_contribution");
        call.Message.ShouldContain("forbidden", Case.Insensitive);
        (await ContributionsAsync(h.Owner, wallet.Id)).TotalCount.ShouldBe(0);
    }
}
