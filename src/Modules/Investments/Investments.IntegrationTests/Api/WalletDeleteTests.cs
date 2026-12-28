namespace Investments.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Investments.IntegrationTests.Infrastructure;

/// <summary>#995 — deleting a wallet that has nothing recorded: who may, when, and losing a race with a new entry.</summary>
public sealed class WalletDeleteTests : IClassFixture<InvestmentsDatabaseFixture>
{
    private readonly InvestmentsDatabaseFixture _fixture;
    private readonly InvestmentsScenario _scenario;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public WalletDeleteTests(InvestmentsDatabaseFixture fixture)
    {
        _fixture = fixture;
        _scenario = new InvestmentsScenario(fixture.Factory);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static Task<HttpResponseMessage> DeleteAsync(HttpClient client, Guid id)
        => client.DeleteAsync($"/api/investments/wallets/{id}", Ct);

    private static async Task<bool> CanDeleteAsync(HttpClient client, Guid id)
        => (await client.GetFromJsonAsync<Deletable>($"/api/investments/wallets/{id}", Ct))!.CanDelete;

    private static Task<HttpResponseMessage> RecordBalanceAsync(HttpClient client, Guid walletId)
        => client.PutAsJsonAsync($"/api/investments/wallets/{walletId}/snapshots/2026-09-01", new { amount = "1" }, Ct);

    private static Task<HttpResponseMessage> RecordDepositAsync(HttpClient client, Guid walletId)
        => client.PostAsJsonAsync(
            $"/api/investments/wallets/{walletId}/contributions",
            new { clientRequestId = Guid.CreateVersion7(), date = "2026-09-01", direction = "Deposit", amount = "1" }, Ct);

    private sealed record Deletable(Guid Id, bool CanDelete);

    private sealed record DeletablePage(List<Deletable> Items);

    /// <summary>An empty wallet, archived or not, is gone for good.</summary>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Delete_EmptyWallet_RemovesIt(bool archived)
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Wrong currency", currency: "USD");
        if (archived)
            (await h.Owner.PostAsync($"/api/investments/wallets/{wallet.Id}/archive", null, Ct)).EnsureSuccessStatusCode();
        var listed = (await h.Owner.GetFromJsonAsync<DeletablePage>("/api/investments/wallets?includeArchived=true", Ct))!;

        var response = await DeleteAsync(h.Owner, wallet.Id);

        listed.Items.ShouldHaveSingleItem().CanDelete.ShouldBeTrue();
        response.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await h.Owner.GetAsync($"/api/investments/wallets/{wallet.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await DeleteAsync(h.Owner, wallet.Id)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>A wallet with a balance or a deposit stays; once that is deleted, so can the wallet be.</summary>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Delete_WalletWithAnEntry_Returns422(bool balance)
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Used");
        var recorded = balance ? await RecordBalanceAsync(h.Owner, wallet.Id) : await RecordDepositAsync(h.Owner, wallet.Id);
        recorded.EnsureSuccessStatusCode();

        var response = await DeleteAsync(h.Owner, wallet.Id);

        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        var listed = (await h.Owner.GetFromJsonAsync<DeletablePage>("/api/investments/wallets", Ct))!;
        listed.Items.ShouldHaveSingleItem().CanDelete.ShouldBeFalse();
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("investments.wallet_not_empty");
        (await CanDeleteAsync(h.Owner, wallet.Id)).ShouldBeFalse();
        (await h.Owner.DeleteAsync(recorded.Headers.Location, Ct)).EnsureSuccessStatusCode();
        (await CanDeleteAsync(h.Owner, wallet.Id)).ShouldBeTrue();
    }

    /// <summary>
    /// The owner, or an adult for a managed member, may delete: not another adult on a shared wallet, not a guest, and
    /// nobody who cannot see it. A child deletes their own.
    /// </summary>
    [Fact]
    public async Task Delete_FollowsTheVisibilityRule()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var child = await _scenario.MemberAsync(h, "Child");
        var guest = await _scenario.MemberAsync(h, "Guest");
        var kid = await InvestmentsScenario.ManagedChildAsync(h);
        var shared = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Joint");
        var secret = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Secret", "Private");
        var kids = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Kid savings", "Private", kid);
        var own = await InvestmentsScenario.CreateWalletAsync(child.Client, "Piggy bank", "Private");

        (await CanDeleteAsync(adult.Client, shared.Id)).ShouldBeFalse();
        (await DeleteAsync(adult.Client, shared.Id)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await DeleteAsync(adult.Client, secret.Id)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await DeleteAsync(child.Client, shared.Id)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await DeleteAsync(guest.Client, shared.Id)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        // A child may not share their wallet, but may delete it.
        (await CanDeleteAsync(child.Client, own.Id)).ShouldBeTrue();
        (await DeleteAsync(child.Client, own.Id)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await CanDeleteAsync(adult.Client, kids.Id)).ShouldBeTrue();
        (await DeleteAsync(adult.Client, kids.Id)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await DeleteAsync(h.Owner, shared.Id)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>A balance or deposit recorded while the wallet is being deleted keeps it: a conflict, not an orphan.</summary>
    [Theory]
    [InlineData("balance_snapshots (id, wallet_id, household_id, as_of, amount, recorded_by_person_id, recorded_by_name, recorded_at, updated_at) SELECT gen_random_uuid(), id, household_id, '2026-09-01', 1, owner_person_id, 'x', now(), now()")]
    [InlineData("contributions (id, wallet_id, household_id, date, direction, amount, recorded_by_person_id, recorded_by_name, recorded_at) SELECT gen_random_uuid(), id, household_id, '2026-09-01', 'Deposit', 1, owner_person_id, 'x', now()")]
    public async Task Delete_LosingToANewEntry_Returns409(string insert)
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Busy");

        var response = await InvestmentsRace.BehindAsync(
            _fixture.ConnectionString,
            $"INSERT INTO {insert} FROM wallets WHERE id = '{wallet.Id}'",
            () => DeleteAsync(h.Owner, wallet.Id));

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await h.Owner.GetAsync($"/api/investments/wallets/{wallet.Id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    /// <summary>Recording into a wallet that is being deleted is a conflict, not a server error.</summary>
    [Theory]
    [InlineData("balance")]
    [InlineData("deposit")]
    [InlineData("check-in")]
    public async Task Record_LosingToADelete_Returns409(string what)
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Doomed");

        var response = await InvestmentsRace.BehindAsync(
            _fixture.ConnectionString,
            $"DELETE FROM wallets WHERE id = '{wallet.Id}'",
            () => what switch
            {
                "balance" => RecordBalanceAsync(h.Owner, wallet.Id),
                "deposit" => RecordDepositAsync(h.Owner, wallet.Id),
                _ => h.Owner.PutAsJsonAsync(
                    "/api/investments/snapshots",
                    new { asOf = "2026-09-01", entries = new[] { new { walletId = wallet.Id, amount = "1" } } }, Ct),
            });

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }
}
