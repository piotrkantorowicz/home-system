namespace Investments.IntegrationTests.Mcp;

using System.Net.Http.Json;
using System.Text.Json;
using global::Investments.Application.Queries.GetWallet;
using global::Investments.Mcp;
using Investments.IntegrationTests.Infrastructure;
using ModelContextProtocol;

/// <summary>#667 — wallet management tools: same wallet as REST shows, other adults' private wallets out of reach, scope enforced.</summary>
public sealed class InvestmentsWalletWriteToolsTests : IClassFixture<InvestmentsDatabaseFixture>
{
    private const string Scopes = $"{InvestmentsMcp.ReadScope} {InvestmentsMcp.WriteScope}";

    private readonly InvestmentsApiFactory _factory;
    private readonly InvestmentsScenario _scenario;
    private readonly InvestmentsMcpHost _mcp;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public InvestmentsWalletWriteToolsTests(InvestmentsDatabaseFixture fixture)
    {
        _factory = fixture.Factory;
        _scenario = new InvestmentsScenario(_factory);
        _mcp = fixture.Mcp;
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<string> RestWalletAsync(HttpClient client, Guid id)
        => InvestmentsMcpHost.Normalize<WalletDto>(await client.GetStringAsync($"/api/investments/wallets/{id}", Ct));

    private static WalletDto Wallet(string json) => JsonSerializer.Deserialize<WalletDto>(json, JsonSerializerOptions.Web)!;

    /// <summary>Each tool returns the wallet exactly as REST then reads it: created, renamed, archived (twice), restored.</summary>
    [Fact]
    public async Task WalletWriteTools_ReturnTheWalletAsRestReadsIt()
    {
        var h = await _scenario.NewHouseholdAsync();

        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);
        var created = await InvestmentsMcpHost.CallAsync(client, "create_wallet", new()
        {
            ["name"] = "Broker",
            ["institution"] = "XTB",
            ["kind"] = "IKE",
            ["currency"] = "PLN",
            ["visibility"] = "Shared",
        });
        var id = Wallet(created).Id;
        InvestmentsMcpHost.Normalize<WalletDto>(created).ShouldBe(await RestWalletAsync(h.Owner, id));

        var updated = await InvestmentsMcpHost.CallAsync(client, "update_wallet", new()
        {
            ["walletId"] = id,
            ["name"] = "Retirement",
            ["visibility"] = "Private",
            ["version"] = Wallet(created).Version,
        });
        InvestmentsMcpHost.Normalize<WalletDto>(updated).ShouldBe(await RestWalletAsync(h.Owner, id));
        Wallet(updated).Name.ShouldBe("Retirement");

        var archived = await InvestmentsMcpHost.CallAsync(client, "archive_wallet", new() { ["walletId"] = id });
        var archivedAgain = await InvestmentsMcpHost.CallAsync(client, "archive_wallet", new() { ["walletId"] = id });
        InvestmentsMcpHost.Normalize<WalletDto>(archivedAgain).ShouldBe(InvestmentsMcpHost.Normalize<WalletDto>(archived));
        InvestmentsMcpHost.Normalize<WalletDto>(archived).ShouldBe(await RestWalletAsync(h.Owner, id));
        Wallet(archived).IsArchived.ShouldBeTrue();

        var restored = await InvestmentsMcpHost.CallAsync(client, "restore_wallet", new() { ["walletId"] = id });
        InvestmentsMcpHost.Normalize<WalletDto>(restored).ShouldBe(await RestWalletAsync(h.Owner, id));
        Wallet(restored).IsArchived.ShouldBeFalse();
    }

    /// <summary>An institution or kind that is sent is changed, and the other one stays.</summary>
    /// <param name="field">The argument that is sent.</param>
    /// <param name="value">Its new value.</param>
    /// <param name="institution">The institution afterwards.</param>
    /// <param name="kind">The kind afterwards.</param>
    [Theory]
    [InlineData("institution", "saxo", "Saxo", "Brokerage")]
    [InlineData("kind", "IKZE", "XTB", "IKZE")]
    public async Task UpdateWallet_WithInstitutionOrKind_ChangesOnlyThat(string field, string value, string institution, string kind)
    {
        var h = await _scenario.NewHouseholdAsync();
        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);
        var created = Wallet(await InvestmentsMcpHost.CallAsync(client, "create_wallet", new()
        {
            ["name"] = "Broker",
            ["institution"] = "XTB",
            ["kind"] = "Brokerage",
            ["currency"] = "PLN",
            ["visibility"] = "Shared",
        }));

        await InvestmentsMcpHost.CallAsync(client, "update_wallet", new()
        {
            ["walletId"] = created.Id,
            ["name"] = "Broker",
            ["visibility"] = "Shared",
            ["version"] = created.Version,
            [field] = value,
        });

        var stored = Wallet(await RestWalletAsync(h.Owner, created.Id));
        (stored.Name, stored.Visibility, stored.Institution, stored.Kind).ShouldBe(("Broker", "Shared", institution, kind));
    }

    /// <summary>An empty wallet is deleted; a repeat reports it as gone.</summary>
    [Fact]
    public async Task DeleteWallet_WhenEmpty_DeletesIt()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Mistake");
        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);

        await InvestmentsMcpHost.CallAsync(client, "delete_wallet", new() { ["walletId"] = wallet.Id });
        var repeat = await InvestmentsMcpHost.CallExpectingErrorAsync(client, "delete_wallet", new() { ["walletId"] = wallet.Id });

        (await InvestmentsScenario.ListAsync(h.Owner)).TotalCount.ShouldBe(0);
        repeat.ShouldContain("not found", Case.Insensitive);
    }

    /// <summary>A wallet with a balance or a deposit stays, and the answer says what to do instead.</summary>
    /// <param name="entry">What the wallet holds.</param>
    [Theory]
    [InlineData("balance")]
    [InlineData("deposit")]
    public async Task DeleteWallet_WithAnEntry_IsRefusedWithTheReason(string entry)
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Used");
        var recorded = entry == "balance"
            ? await h.Owner.PutAsJsonAsync($"/api/investments/wallets/{wallet.Id}/snapshots/2026-09-01", new { amount = "10" }, Ct)
            : await h.Owner.PostAsJsonAsync($"/api/investments/wallets/{wallet.Id}/contributions",
                new { clientRequestId = Guid.CreateVersion7(), date = "2026-09-01", direction = "Deposit", amount = "10" }, Ct);
        recorded.EnsureSuccessStatusCode();
        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);

        var refused = await InvestmentsMcpHost.CallExpectingErrorAsync(client, "delete_wallet", new() { ["walletId"] = wallet.Id });

        refused.ShouldContain("Archive it instead");
        (await InvestmentsScenario.ListAsync(h.Owner)).TotalCount.ShouldBe(1);
    }

    /// <summary>An adult who only sees another adult's shared wallet cannot delete it, and is told why.</summary>
    [Fact]
    public async Task DeleteWallet_OfAnotherAdult_IsRefusedWithTheReason()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var theirs = await InvestmentsScenario.CreateWalletAsync(adult.Client, "Theirs", "Shared");
        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);

        var refused = await InvestmentsMcpHost.CallExpectingErrorAsync(client, "delete_wallet", new() { ["walletId"] = theirs.Id });

        refused.ShouldContain("Only the wallet's owner");
        Wallet(await RestWalletAsync(adult.Client, theirs.Id)).Name.ShouldBe("Theirs");
    }

    /// <summary>Renaming without an institution or kind leaves a corrected wallet as it was.</summary>
    [Fact]
    public async Task UpdateWallet_KeepsACorrectedInstitutionAndKind()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Broker");
        var corrected = await h.Owner.PutAsJsonAsync($"/api/investments/wallets/{wallet.Id}",
            new { name = "Broker", visibility = "Shared", institution = "Saxo", kind = "IKZE", version = wallet.Version }, Ct);
        corrected.EnsureSuccessStatusCode();

        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);
        var version = Wallet(await InvestmentsMcpHost.CallAsync(client, "get_wallet", new() { ["walletId"] = wallet.Id })).Version;
        var renamed = Wallet(await InvestmentsMcpHost.CallAsync(client, "update_wallet", new()
        {
            ["walletId"] = wallet.Id,
            ["name"] = "Retirement",
            ["visibility"] = "Shared",
            ["version"] = version,
        }));

        (renamed.Name, renamed.Institution, renamed.Kind).ShouldBe(("Retirement", "Saxo", "IKZE"));
    }

    /// <summary>An update with a version the wallet has moved past is refused with a reload hint and changes nothing.</summary>
    [Fact]
    public async Task UpdateWallet_WithStaleVersion_IsRefused()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Broker", "Shared");

        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);
        var version = Wallet(await InvestmentsMcpHost.CallAsync(client, "get_wallet", new() { ["walletId"] = wallet.Id })).Version;
        await InvestmentsMcpHost.CallAsync(client, "update_wallet", new()
        {
            ["walletId"] = wallet.Id,
            ["name"] = "First",
            ["visibility"] = "Shared",
            ["version"] = version,
        });
        var stale = await InvestmentsMcpHost.CallExpectingErrorAsync(client, "update_wallet", new()
        {
            ["walletId"] = wallet.Id,
            ["name"] = "Second",
            ["visibility"] = "Shared",
            ["version"] = version,
        });

        stale.ShouldContain("changed by someone else");
        Wallet(await RestWalletAsync(h.Owner, wallet.Id)).Name.ShouldBe("First");
    }

    /// <summary>Updating, archiving, restoring or deleting another adult's private wallet fails exactly like a missing wallet.</summary>
    [Fact]
    public async Task WalletWriteTools_WithAnotherAdultsPrivateWallet_FailLikeMissing()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var theirs = await InvestmentsScenario.CreateWalletAsync(adult.Client, "Theirs", "Private");
        var absent = Guid.CreateVersion7();

        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), Scopes);
        foreach (var (tool, extra) in new (string, Dictionary<string, object?>)[]
        {
            ("update_wallet", new() { ["name"] = "Mine now", ["visibility"] = "Shared", ["version"] = 1u }),
            ("archive_wallet", []),
            ("restore_wallet", []),
            ("delete_wallet", []),
        })
        {
            var hidden = await InvestmentsMcpHost.CallExpectingErrorAsync(client, tool, new(extra) { ["walletId"] = theirs.Id });
            var missing = await InvestmentsMcpHost.CallExpectingErrorAsync(client, tool, new(extra) { ["walletId"] = absent });

            hidden.Replace(theirs.Id.ToString(), "{id}", StringComparison.Ordinal)
                .ShouldBe(missing.Replace(absent.ToString(), "{id}", StringComparison.Ordinal), tool);
        }

        var stored = Wallet(await RestWalletAsync(adult.Client, theirs.Id));
        stored.Name.ShouldBe("Theirs");
        stored.IsArchived.ShouldBeFalse();
    }

    /// <summary>A token with only the read scope neither lists nor runs the wallet write tools.</summary>
    [Fact]
    public async Task WalletWriteTools_WithoutWriteScope_AreHiddenAndRejected()
    {
        var h = await _scenario.NewHouseholdAsync();

        await using var client = await _mcp.ConnectAsync(InvestmentsMcpHost.Subject(h.Owner), InvestmentsMcp.ReadScope);
        var tools = await client.ListToolsAsync(cancellationToken: Ct);
        var call = await Should.ThrowAsync<McpProtocolException>(() => client.CallToolAsync(
            "create_wallet",
            new Dictionary<string, object?>
            {
                ["name"] = "Broker",
                ["institution"] = "XTB",
                ["kind"] = "IKE",
                ["currency"] = "PLN",
                ["visibility"] = "Shared",
            },
            cancellationToken: Ct).AsTask());

        string[] writeTools = ["create_wallet", "update_wallet", "archive_wallet", "restore_wallet", "delete_wallet"];
        tools.ShouldNotContain(t => writeTools.Contains(t.Name));
        call.Message.ShouldContain("forbidden", Case.Insensitive);
        (await InvestmentsScenario.ListAsync(h.Owner)).TotalCount.ShouldBe(0);
    }
}
