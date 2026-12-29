namespace Investments.IntegrationTests.Mcp;

using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using Investments.IntegrationTests.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Shared.Abstractions.Core.Domain;
using Shared.Infrastructure.Web;

/// <summary>#1225 — which saved balances, deposits and wallets a write would delete or overwrite, read as the caller before the tool runs.</summary>
public sealed class InvestmentsLossReaderTests : IClassFixture<InvestmentsDatabaseFixture>
{
    private readonly InvestmentsScenario _scenario;
    private readonly InvestmentsMcpHost _mcp;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public InvestmentsLossReaderTests(InvestmentsDatabaseFixture fixture)
    {
        _scenario = new InvestmentsScenario(fixture.Factory);
        _mcp = fixture.Mcp;
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>The balance of that date is listed with its note, not the one of another date.</summary>
    [Fact]
    public async Task DeleteSnapshot_ListsTheBalance()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await WalletAsync(h.Owner, "Broker");
        await BalanceAsync(h.Owner, wallet, "2026-09-01", "1200.5", "payday");
        await BalanceAsync(h.Owner, wallet, "2026-09-02", "7", null);

        var loss = await LossAsync(h.Owner, "delete_snapshot", new { walletId = wallet, asOf = "2026-09-01" });

        loss.Kind.ShouldBe(ToolLoss.Deleted);
        Json(loss).ShouldBe("""{"amount":"1200.50 PLN","note":"payday"}""");
        await Should.ThrowAsync<NotFoundException>(() => LossAsync(h.Owner, "delete_snapshot", new { walletId = wallet, asOf = "2026-08-31" }));
    }

    /// <summary>Only what changes is listed: an omitted note is kept by the tool, an empty one clears it.</summary>
    /// <param name="amount">The amount the call sends.</param>
    /// <param name="note">The note the call sends.</param>
    /// <param name="expected">The saved values that are overwritten.</param>
    [Theory]
    [InlineData("1300", null, """{"amount":"1200.50 PLN"}""")]
    [InlineData("1200.5", null, "{}")]
    [InlineData("1200.50", " payday ", "{}")]
    [InlineData("1200.50", "", """{"note":"payday"}""")]
    [InlineData("1300", "bonus", """{"amount":"1200.50 PLN","note":"payday"}""")]
    public async Task RecordSnapshot_OnADateWithABalance_ListsWhatIsOverwritten(string amount, string? note, string expected)
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await WalletAsync(h.Owner, "Broker");
        await BalanceAsync(h.Owner, wallet, "2026-09-01", "1200.5", "payday");

        var loss = await LossAsync(h.Owner, "record_snapshot", new { walletId = wallet, asOf = "2026-09-01", amount, note });

        loss.Kind.ShouldBe(ToolLoss.Replaced);
        Json(loss).ShouldBe(expected);
    }

    /// <summary>A date without a balance has nothing to lose, also when an earlier date has one.</summary>
    [Fact]
    public async Task RecordSnapshot_OnANewDate_ListsNothing()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await WalletAsync(h.Owner, "Broker");
        await BalanceAsync(h.Owner, wallet, "2026-09-01", "1200.5", "payday");

        var loss = await LossAsync(h.Owner, "record_snapshot", new { walletId = wallet, asOf = "2026-09-02", amount = "1" });

        loss.Values.ShouldBeEmpty();
    }

    /// <summary>A check-in lists each wallet whose balance changes, by name, in the order they were sent.</summary>
    [Fact]
    public async Task RecordCheckIn_ListsOnlyTheWalletsThatChange()
    {
        var h = await _scenario.NewHouseholdAsync();
        var (changed, same, added, noted) = (await WalletAsync(h.Owner, "Changed"), await WalletAsync(h.Owner, "Same"),
            await WalletAsync(h.Owner, "New"), await WalletAsync(h.Owner, "Noted"));
        await BalanceAsync(h.Owner, changed, "2026-09-01", "100", null);
        await BalanceAsync(h.Owner, same, "2026-09-01", "200", "kept");
        await BalanceAsync(h.Owner, noted, "2026-09-01", "300", "old");

        var loss = await LossAsync(h.Owner, "record_check_in", new
        {
            asOf = "2026-09-01",
            entries = new object[]
            {
                new { walletId = noted, amount = "300", note = "new" },
                new { walletId = same, amount = "200.00" },
                new { walletId = added, amount = "5" },
                new { walletId = changed, amount = "101" },
            },
        });
        var none = await LossAsync(h.Owner, "record_check_in", new { asOf = "2026-09-02", entries = new[] { new { walletId = changed, amount = "1" } } });

        loss.Kind.ShouldBe(ToolLoss.Replaced);
        Json(loss).ShouldBe("""{"entries":[{"walletId":"Noted","note":"old"},{"walletId":"Changed","amount":"100.00 PLN"}]}""");
        none.Values.ShouldBeEmpty();
    }

    /// <summary>A changed wallet lists only the saved values that really change.</summary>
    /// <param name="name">The name the call sends.</param>
    /// <param name="visibility">The visibility the call sends.</param>
    /// <param name="institution">The institution the call sends.</param>
    /// <param name="kind">The kind the call sends.</param>
    /// <param name="expected">The saved values that are overwritten.</param>
    [Theory]
    [InlineData("Broker", "Shared", null, null, "{}")]
    [InlineData(" Broker ", "shared", "xtb", " brokerage ", "{}")]
    [InlineData("Retirement", "Shared", null, null, """{"name":"Broker"}""")]
    [InlineData("Broker", "Shared", "Saxo", null, """{"institution":"XTB"}""")]
    [InlineData("broker", "Private", "Saxo", "IKE", """{"name":"Broker","visibility":"Shared","institution":"XTB","kind":"Brokerage"}""")]
    public async Task UpdateWallet_ListsWhatIsOverwritten(string name, string visibility, string? institution, string? kind, string expected)
    {
        var h = await _scenario.NewHouseholdAsync();
        var created = await h.Owner.PostAsJsonAsync("/api/investments/wallets",
            new { name = "Broker", institution = "XTB", kind = "Brokerage", currency = "PLN", visibility = "Shared" }, Ct);
        created.EnsureSuccessStatusCode();
        var wallet = (await created.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();

        var loss = await LossAsync(h.Owner, "update_wallet", new { walletId = wallet, name, visibility, version = 1, institution, kind });

        loss.Kind.ShouldBe(ToolLoss.Replaced);
        Json(loss).ShouldBe(expected);
    }

    /// <summary>A deleted wallet is described, so that the right one is confirmed.</summary>
    [Fact]
    public async Task DeleteWallet_ListsTheWallet()
    {
        var h = await _scenario.NewHouseholdAsync();
        var created = await h.Owner.PostAsJsonAsync("/api/investments/wallets",
            new { name = "Mistake", institution = "PKOBP", kind = "Savings", currency = "EUR", visibility = "Private" }, Ct);
        created.EnsureSuccessStatusCode();
        var wallet = (await created.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();

        var loss = await LossAsync(h.Owner, "delete_wallet", new { walletId = wallet });

        loss.Kind.ShouldBe(ToolLoss.Deleted);
        Json(loss).ShouldBe("""{"name":"Mistake","visibility":"Private","institution":"PKOBP","kind":"Savings","currency":"EUR"}""");
    }

    /// <summary>A corrected deposit lists only the saved values that really change: an omitted note is kept, an empty one clears it.</summary>
    /// <param name="date">The date the call sends.</param>
    /// <param name="direction">The direction the call sends.</param>
    /// <param name="amount">The amount the call sends.</param>
    /// <param name="note">The note the call sends.</param>
    /// <param name="expected">The saved values that are overwritten.</param>
    [Theory]
    [InlineData("2026-09-01", "deposit", "500", null, "{}")]
    [InlineData("2026-09-01", "Deposit", "500.00", " payday ", "{}")]
    [InlineData("2026-09-02", "Deposit", "500", null, """{"date":"2026-09-01"}""")]
    [InlineData("2026-09-01", "Deposit", "500", "", """{"note":"payday"}""")]
    [InlineData("2026-09-02", "Withdrawal", "5", "x", """{"date":"2026-09-01","direction":"Deposit","amount":"500.00 PLN","note":"payday"}""")]
    public async Task UpdateContribution_ListsWhatIsOverwritten(string date, string direction, string amount, string? note, string expected)
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await WalletAsync(h.Owner, "Broker");
        var entry = await DepositAsync(h.Owner, wallet);

        var loss = await LossAsync(h.Owner, "update_contribution",
            new { walletId = wallet, contributionId = entry, date, direction, amount, note, version = 1 });

        loss.Kind.ShouldBe(ToolLoss.Replaced);
        Json(loss).ShouldBe(expected);
    }

    /// <summary>Another adult's private wallet and its deposits are not found.</summary>
    [Fact]
    public async Task ForeignWallets_CannotBeRead()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var theirs = (await InvestmentsScenario.CreateWalletAsync(adult.Client, "Theirs", "Private")).Id;
        var entry = await DepositAsync(adult.Client, theirs);

        await Should.ThrowAsync<NotFoundException>(() => LossAsync(h.Owner, "delete_wallet", new { walletId = theirs }));
        await Should.ThrowAsync<NotFoundException>(() => LossAsync(h.Owner, "update_wallet",
            new { walletId = theirs, name = "Mine", visibility = "Shared", version = 1 }));
        await Should.ThrowAsync<NotFoundException>(() => LossAsync(h.Owner, "update_contribution",
            new { walletId = theirs, contributionId = entry, date = "2026-09-01", direction = "Deposit", amount = "1", version = 1 }));
    }

    /// <summary>Another adult's private wallet is not found, also as one of several in a check-in.</summary>
    [Fact]
    public async Task ForeignBalances_CannotBeRead()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var theirs = (await InvestmentsScenario.CreateWalletAsync(adult.Client, "Theirs", "Private")).Id;
        await BalanceAsync(adult.Client, theirs, "2026-09-01", "99", null);
        var mine = await WalletAsync(h.Owner, "Mine");

        await Should.ThrowAsync<NotFoundException>(() => LossAsync(h.Owner, "delete_snapshot", new { walletId = theirs, asOf = "2026-09-01" }));
        await Should.ThrowAsync<NotFoundException>(() => LossAsync(h.Owner, "record_snapshot", new { walletId = theirs, asOf = "2026-09-01", amount = "1" }));
        await Should.ThrowAsync<NotFoundException>(() => LossAsync(h.Owner, "record_check_in",
            new { asOf = "2026-09-01", entries = new[] { new { walletId = mine, amount = "1" }, new { walletId = theirs, amount = "1" } } }));
    }

    private static string Json(ToolLoss loss) => JsonSerializer.Serialize(loss.Values);

    private async Task<ToolLoss> LossAsync(HttpClient rest, string tool, object args)
        => (await _mcp.Services.GetRequiredService<McpToolInvoker>().ReadLossAsync(
            new ClaimsPrincipal(new ClaimsIdentity([new Claim("sub", InvestmentsMcpHost.Subject(rest))], "test")),
            tool,
            JsonSerializer.SerializeToElement(args).EnumerateObject().ToDictionary(p => p.Name, p => p.Value),
            Ct)).ShouldNotBeNull();

    private static async Task<Guid> WalletAsync(HttpClient client, string name)
        => (await InvestmentsScenario.CreateWalletAsync(client, name, "Shared")).Id;

    private static async Task<Guid> DepositAsync(HttpClient client, Guid wallet)
    {
        var recorded = await client.PostAsJsonAsync($"/api/investments/wallets/{wallet}/contributions",
            new { clientRequestId = Guid.CreateVersion7(), date = "2026-09-01", direction = "Deposit", amount = "500", note = "payday" }, Ct);
        recorded.EnsureSuccessStatusCode();
        return (await recorded.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetGuid();
    }

    private static async Task BalanceAsync(HttpClient client, Guid wallet, string asOf, string amount, string? note)
        => (await client.PutAsJsonAsync($"/api/investments/wallets/{wallet}/snapshots/{asOf}", new { amount, note }, Ct)).EnsureSuccessStatusCode();
}
