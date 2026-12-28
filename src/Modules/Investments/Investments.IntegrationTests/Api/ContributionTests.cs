namespace Investments.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using global::Investments.Domain.ValueObjects;
using global::Investments.Infrastructure.Persistence;
using Investments.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Npgsql;

/// <summary>#794 — deposits and withdrawals: validation, archive rules, visibility, ordering.</summary>
public sealed class ContributionTests : IClassFixture<InvestmentsDatabaseFixture>
{
    private readonly InvestmentsDatabaseFixture _fixture;
    private readonly InvestmentsApiFactory _factory;
    private readonly InvestmentsScenario _scenario;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public ContributionTests(InvestmentsDatabaseFixture fixture)
    {
        _fixture = fixture;
        _factory = fixture.Factory;
        _scenario = new InvestmentsScenario(_factory);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static Task<HttpResponseMessage> PostAsync(
        HttpClient client, Guid walletId, string date, string amount, string direction = "Deposit", string? note = null,
        Guid? requestId = null)
        => client.PostAsJsonAsync(
            $"/api/investments/wallets/{walletId}/contributions",
            new { clientRequestId = requestId ?? Guid.CreateVersion7(), date, direction, amount, note }, Ct);

    private static async Task<Contribution> CreateAsync(
        HttpClient client, Guid walletId, string date, string amount, string direction = "Deposit")
    {
        var response = await PostAsync(client, walletId, date, amount, direction);
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<Contribution>(Ct))!;
    }

    private static Task<HttpResponseMessage> PutAsync(HttpClient client, Guid walletId, Guid id, object body)
        => client.PutAsJsonAsync($"/api/investments/wallets/{walletId}/contributions/{id}", body, Ct);

    private static object Correction(string amount, uint version)
        => new { date = "2026-09-01", direction = "Deposit", amount, version };

    private static async Task<ContributionPage> ListAsync(HttpClient client, Guid walletId, string query = "")
        => (await client.GetFromJsonAsync<ContributionPage>($"/api/investments/wallets/{walletId}/contributions{query}", Ct))!;

    private sealed record Contribution(
        Guid Id, DateOnly Date, string Direction, string Amount, string? Note, string RecordedByName, uint Version);

    private sealed record ContributionPage(List<Contribution> Items, int TotalCount);

    private sealed record ChangedWallet(Guid Id, string? ChangeSincePrevious);

    private sealed record ChangedWalletPage(List<ChangedWallet> Items);

    private sealed record ChangedSnapshot(DateOnly AsOf, string? Change);

    private sealed record ChangedSnapshotPage(List<ChangedSnapshot> Items);

    private sealed record GainWallet(string? GainPln, bool BalanceOutdated);

    private sealed record GainNetWorth(List<GainWallet> Wallets, string? Gain);

    /// <summary>1100, deposit 200, then 1320: the change is 20, not 220; a newer deposit leaves no gain.</summary>
    [Fact]
    public async Task Change_TakesDepositsOut_AndNewerDepositOutdatesTheBalance()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        async Task BalanceAsync(string date, string amount)
            => (await h.Owner.PutAsJsonAsync($"/api/investments/wallets/{wallet.Id}/snapshots/{date}", new { amount }, Ct))
                .EnsureSuccessStatusCode();
        await BalanceAsync("2026-08-01", "1100");
        await CreateAsync(h.Owner, wallet.Id, "2026-08-15", "200");
        await BalanceAsync("2026-09-01", "1320");

        var list = (await h.Owner.GetFromJsonAsync<ChangedWalletPage>("/api/investments/wallets", Ct))!;
        var one = (await h.Owner.GetFromJsonAsync<ChangedWallet>($"/api/investments/wallets/{wallet.Id}", Ct))!;
        var history = (await h.Owner.GetFromJsonAsync<ChangedSnapshotPage>($"/api/investments/wallets/{wallet.Id}/snapshots?pageSize=1", Ct))!;
        await CreateAsync(h.Owner, wallet.Id, "2026-09-02", "500");
        var netWorth = (await h.Owner.GetFromJsonAsync<GainNetWorth>("/api/investments/net-worth", Ct))!;

        list.Items.ShouldHaveSingleItem().ChangeSincePrevious.ShouldBe("20.00");
        one.ChangeSincePrevious.ShouldBe("20.00");
        history.Items.ShouldHaveSingleItem().Change.ShouldBe("20.00");
        netWorth.Wallets.ShouldHaveSingleItem().ShouldBe(new GainWallet(null, BalanceOutdated: true));
        netWorth.Gain.ShouldBeNull();
    }

    /// <summary>All four fields are corrected, also on an archived wallet; an omitted note is kept and an empty one clears it.</summary>
    [Fact]
    public async Task Put_CorrectsDateDirectionAmountAndNote()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        var created = await CreateAsync(h.Owner, wallet.Id, "2026-09-01", "500");
        (await h.Owner.PostAsync($"/api/investments/wallets/{wallet.Id}/archive", null, Ct)).EnsureSuccessStatusCode();

        var response = await PutAsync(h.Owner, wallet.Id, created.Id,
            new { date = "2026-08-20", direction = "Withdrawal", amount = "75.5", note = " moved out ", version = created.Version });
        var updated = (await response.Content.ReadFromJsonAsync<Contribution>(Ct))!;
        var kept = await PutAsync(h.Owner, wallet.Id, created.Id,
            new { date = "2026-08-20", direction = "Withdrawal", amount = "80", version = updated.Version });
        var keptEntry = (await kept.Content.ReadFromJsonAsync<Contribution>(Ct))!;
        var cleared = await PutAsync(h.Owner, wallet.Id, created.Id,
            new { date = "2026-08-20", direction = "Withdrawal", amount = "80", note = "", version = keptEntry.Version });

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        updated.ShouldBe(new Contribution(
            created.Id, new DateOnly(2026, 8, 20), "Withdrawal", "75.50", "moved out", "Owner", updated.Version));
        updated.Version.ShouldNotBe(created.Version);
        keptEntry.Note.ShouldBe("moved out");
        cleared.StatusCode.ShouldBe(HttpStatusCode.OK);
        var listed = (await ListAsync(h.Owner, wallet.Id)).Items.ShouldHaveSingleItem();
        listed.ShouldBe(keptEntry with { Note = null, Version = listed.Version });
    }

    /// <summary>A correction made from an entry that has changed since is a conflict and changes nothing.</summary>
    [Fact]
    public async Task Put_StaleVersion_Returns409()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        var created = await CreateAsync(h.Owner, wallet.Id, "2026-09-01", "500");
        (await PutAsync(h.Owner, wallet.Id, created.Id, Correction("600", created.Version))).EnsureSuccessStatusCode();

        var stale = await PutAsync(h.Owner, wallet.Id, created.Id, Correction("700", created.Version));

        stale.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await ListAsync(h.Owner, wallet.Id)).Items.ShouldHaveSingleItem().Amount.ShouldBe("600.00");
    }

    /// <summary>A delete that loses to a correction of the same entry is a conflict, and so is a correction that loses to another.</summary>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Write_LosingToAnotherCorrection_Returns409(bool delete)
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        var created = await CreateAsync(h.Owner, wallet.Id, "2026-09-01", "500");

        var response = await InvestmentsRace.BehindAsync(
            _fixture.ConnectionString,
            $"UPDATE contributions SET amount = 600 WHERE id = '{created.Id}'",
            () => delete
                ? h.Owner.DeleteAsync($"/api/investments/wallets/{wallet.Id}/contributions/{created.Id}", Ct)
                : PutAsync(h.Owner, wallet.Id, created.Id, Correction("700", created.Version)));

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await ListAsync(h.Owner, wallet.Id)).Items.ShouldHaveSingleItem().Amount.ShouldBe("600.00");
    }

    /// <summary>A correction keeps the rules of a new entry: 400 for bad input, 422 for a bad date, 404 for no such entry.</summary>
    [Fact]
    public async Task Put_Invalid_IsRefused()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        var other = await InvestmentsScenario.CreateWalletAsync(h.Owner, "IKE", kind: "IKE");
        var created = await CreateAsync(h.Owner, wallet.Id, "2026-09-01", "500");

        var zero = await PutAsync(h.Owner, wallet.Id, created.Id, Correction("0", created.Version));
        var future = await PutAsync(h.Owner, wallet.Id, created.Id,
            new { date = "2026-12-31", direction = "Deposit", amount = "500", version = created.Version });
        var elsewhere = await PutAsync(h.Owner, other.Id, created.Id, Correction("1", created.Version));

        zero.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        future.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        elsewhere.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await ListAsync(h.Owner, wallet.Id)).Items.ShouldHaveSingleItem().ShouldBe(created);
    }

    /// <summary>Correcting follows wallet access for a child, a guest, another adult and an adult for a managed member.</summary>
    [Fact]
    public async Task Put_FollowsWalletAccess()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var child = await _scenario.MemberAsync(h, "Child");
        var guest = await _scenario.MemberAsync(h, "Guest");
        var kid = await InvestmentsScenario.ManagedChildAsync(h);
        var secret = await InvestmentsScenario.CreateWalletAsync(adult.Client, "Secret", "Private");
        var kids = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Kid savings", "Private", kid);
        var own = await InvestmentsScenario.CreateWalletAsync(child.Client, "Piggy bank", "Private");
        var shared = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Joint");
        var inSecret = await CreateAsync(adult.Client, secret.Id, "2026-09-01", "1");
        var inKids = await CreateAsync(h.Owner, kids.Id, "2026-09-01", "1");
        var inOwn = await CreateAsync(child.Client, own.Id, "2026-09-01", "1");
        var inShared = await CreateAsync(h.Owner, shared.Id, "2026-09-01", "1");

        Task<HttpResponseMessage> CorrectAsync(HttpClient client, Guid walletId, Contribution entry)
            => PutAsync(client, walletId, entry.Id, Correction("2", entry.Version));

        (await CorrectAsync(h.Owner, secret.Id, inSecret)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await CorrectAsync(child.Client, shared.Id, inShared)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await CorrectAsync(guest.Client, shared.Id, inShared)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await CorrectAsync(child.Client, own.Id, inOwn)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await CorrectAsync(h.Owner, kids.Id, inKids)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await CorrectAsync(adult.Client, shared.Id, inShared)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    /// <summary>
    /// The first request sent again after its entry was corrected returns the entry as it is now: no second entry and
    /// no old values. The corrected values under that request id are different data, so a conflict.
    /// </summary>
    [Fact]
    public async Task Post_SameRequestAfterCorrection_ReturnsTheCorrectedEntry()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        var requestId = Guid.CreateVersion7();
        var first = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "500", note: "top-up", requestId: requestId);
        var saved = (await first.Content.ReadFromJsonAsync<Contribution>(Ct))!;
        var once = await PutAsync(h.Owner, wallet.Id, saved.Id, Correction("600", saved.Version));
        var onceEntry = (await once.Content.ReadFromJsonAsync<Contribution>(Ct))!;
        (await PutAsync(h.Owner, wallet.Id, saved.Id, Correction("650", onceEntry.Version))).EnsureSuccessStatusCode();

        var again = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "500", note: "top-up", requestId: requestId);
        var corrected = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "650", note: "top-up", requestId: requestId);

        again.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await again.Content.ReadFromJsonAsync<Contribution>(Ct))!.Amount.ShouldBe("650.00");
        corrected.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await ListAsync(h.Owner, wallet.Id)).Items.ShouldHaveSingleItem().Amount.ShouldBe("650.00");
    }

    /// <summary>After a note is cleared, nothing in the stored row still spells it.</summary>
    [Fact]
    public async Task Put_ClearingTheNote_LeavesNoCopyOfItInTheRow()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        var post = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "500", note: "secret reason");
        var created = (await post.Content.ReadFromJsonAsync<Contribution>(Ct))!;

        (await PutAsync(h.Owner, wallet.Id, created.Id,
            new { date = "2026-09-01", direction = "Deposit", amount = "500", note = "", version = created.Version }))
            .EnsureSuccessStatusCode();

        await using var database = new NpgsqlConnection(_fixture.ConnectionString);
        await database.OpenAsync(Ct);
        await using var read = new NpgsqlCommand($"SELECT row_to_json(c)::text FROM contributions c WHERE id = '{created.Id}'", database);
        var row = (string)(await read.ExecuteScalarAsync(Ct))!;
        row.ShouldContain("submitted_hash");
        row.ShouldNotContain("secret");
    }

    /// <summary>A deposit is created with a location and normalised amount, and the list shows it.</summary>
    [Fact]
    public async Task Post_Valid_CreatesAndLists()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "IKE", kind: "IKE");

        var response = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "500.5", note: " top-up ");
        var list = await ListAsync(h.Owner, wallet.Id);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var created = (await response.Content.ReadFromJsonAsync<Contribution>(Ct))!;
        response.Headers.Location!.ToString().ShouldBe($"/api/investments/wallets/{wallet.Id}/contributions/{created.Id}");
        list.Items.ShouldHaveSingleItem().ShouldBe(
            new Contribution(created.Id, new DateOnly(2026, 9, 1), "Deposit", "500.50", "top-up", "Owner", created.Version));
    }

    /// <summary>The same request again returns the entry that was saved, also with the note untrimmed and once the wallet is archived.</summary>
    [Fact]
    public async Task Post_SameRequestAgain_ReturnsTheSavedEntry()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        var requestId = Guid.CreateVersion7();
        var first = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "500", note: "top-up", requestId: requestId);
        var saved = await first.Content.ReadFromJsonAsync<Contribution>(Ct);

        var again = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "500.00", note: " top-up ", requestId: requestId);
        (await h.Owner.PostAsync($"/api/investments/wallets/{wallet.Id}/archive", null, Ct)).EnsureSuccessStatusCode();
        var archived = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "500", note: "top-up", requestId: requestId);

        first.StatusCode.ShouldBe(HttpStatusCode.Created);
        again.StatusCode.ShouldBe(HttpStatusCode.OK);
        archived.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await again.Content.ReadFromJsonAsync<Contribution>(Ct)).ShouldBe(saved);
        (await archived.Content.ReadFromJsonAsync<Contribution>(Ct)).ShouldBe(saved);
        (await ListAsync(h.Owner, wallet.Id)).Items.ShouldHaveSingleItem().ShouldBe(saved);
    }

    /// <summary>A request id that is used again for anything else is a conflict, also in another wallet, and records nothing.</summary>
    [Fact]
    public async Task Post_SameRequestIdWithOtherData_Returns409()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        var other = await InvestmentsScenario.CreateWalletAsync(h.Owner, "IKE", kind: "IKE");
        var requestId = Guid.CreateVersion7();
        (await PostAsync(h.Owner, wallet.Id, "2026-09-01", "500", requestId: requestId)).EnsureSuccessStatusCode();

        HttpResponseMessage[] changed =
        [
            await PostAsync(h.Owner, wallet.Id, "2026-09-01", "501", requestId: requestId),
            await PostAsync(h.Owner, wallet.Id, "2026-09-02", "500", requestId: requestId),
            await PostAsync(h.Owner, wallet.Id, "2026-09-01", "500", "Withdrawal", requestId: requestId),
            await PostAsync(h.Owner, wallet.Id, "2026-09-01", "500", note: "x", requestId: requestId),
            await PostAsync(h.Owner, other.Id, "2026-09-01", "500", requestId: requestId),
        ];

        changed.ShouldAllBe(r => r.StatusCode == HttpStatusCode.Conflict);
        (await ListAsync(h.Owner, wallet.Id)).TotalCount.ShouldBe(1);
        (await ListAsync(h.Owner, other.Id)).TotalCount.ShouldBe(0);
    }

    /// <summary>The same request several times at once records one entry, and every answer holds it.</summary>
    [Fact]
    public async Task Post_SameRequestAtTheSameTime_RecordsOnce()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        var requestId = Guid.CreateVersion7();

        var responses = await Task.WhenAll(Enumerable.Range(0, 8)
            .Select(_ => PostAsync(h.Owner, wallet.Id, "2026-09-01", "500", requestId: requestId)));

        responses.Count(r => r.StatusCode == HttpStatusCode.Created).ShouldBe(1);
        responses.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(7);
        var saved = (await ListAsync(h.Owner, wallet.Id)).Items.ShouldHaveSingleItem();
        foreach (var response in responses)
            (await response.Content.ReadFromJsonAsync<Contribution>(Ct))!.Id.ShouldBe(saved.Id);
    }

    /// <summary>A request id belongs to the person who sent it, and one of an entry deleted since then records again.</summary>
    [Fact]
    public async Task Post_SameRequestId_ByAnotherPersonOrAfterDelete_Records()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB", "Shared");
        var requestId = Guid.CreateVersion7();
        var first = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "500", requestId: requestId);
        var saved = (await first.Content.ReadFromJsonAsync<Contribution>(Ct))!;

        var byAdult = await PostAsync(adult.Client, wallet.Id, "2026-09-01", "500", requestId: requestId);
        (await h.Owner.DeleteAsync($"/api/investments/wallets/{wallet.Id}/contributions/{saved.Id}", Ct)).EnsureSuccessStatusCode();
        var afterDelete = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "500", requestId: requestId);

        byAdult.StatusCode.ShouldBe(HttpStatusCode.Created);
        afterDelete.StatusCode.ShouldBe(HttpStatusCode.Created);
        (await ListAsync(h.Owner, wallet.Id)).TotalCount.ShouldBe(2);
    }

    /// <summary>An all-zero request id is 400.</summary>
    [Fact]
    public async Task Post_WithoutRequestId_IsRejected()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");

        var response = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "10", requestId: Guid.Empty);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("ClientRequestId");
    }

    /// <summary>Zero, negative, over-precise and unknown-direction bodies are 400; a future or too-early date is 422.</summary>
    /// <param name="date">Body date.</param>
    /// <param name="amount">Body amount.</param>
    /// <param name="direction">Body direction.</param>
    /// <param name="expected">Expected status.</param>
    [Theory]
    [InlineData("2026-09-01", "0", "Deposit", HttpStatusCode.BadRequest)]
    [InlineData("2026-09-01", "-1", "Deposit", HttpStatusCode.BadRequest)]
    [InlineData("2026-09-01", "1.234", "Deposit", HttpStatusCode.BadRequest)]
    [InlineData("2026-09-01", "10", "Transfer", HttpStatusCode.BadRequest)]
    [InlineData("2026-09-01", "10", "1", HttpStatusCode.BadRequest)]
    [InlineData("2026-09-13", "10", "Deposit", HttpStatusCode.UnprocessableEntity)]
    [InlineData("2002-01-01", "10", "Deposit", HttpStatusCode.UnprocessableEntity)]
    public async Task Post_Invalid_IsRejected(string date, string amount, string direction, HttpStatusCode expected)
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");

        var response = await PostAsync(h.Owner, wallet.Id, date, amount, direction);

        response.StatusCode.ShouldBe(expected);
        (await ListAsync(h.Owner, wallet.Id)).TotalCount.ShouldBe(0);
    }

    /// <summary>A note over 200 characters is 400.</summary>
    [Fact]
    public async Task Post_NoteTooLong_IsRejected()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");

        var response = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "10", note: new string('x', 201));

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <summary>An archived wallet rejects a new contribution but allows deleting existing ones.</summary>
    [Fact]
    public async Task ArchivedWallet_RejectsNew_AllowsDelete()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Closed deposit", kind: "Savings");
        var existing = await CreateAsync(h.Owner, wallet.Id, "2026-08-31", "500");
        (await h.Owner.PostAsync($"/api/investments/wallets/{wallet.Id}/archive", null, Ct)).EnsureSuccessStatusCode();

        var post = await PostAsync(h.Owner, wallet.Id, "2026-09-01", "100");
        var delete = await h.Owner.DeleteAsync($"/api/investments/wallets/{wallet.Id}/contributions/{existing.Id}", Ct);

        post.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        delete.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await ListAsync(h.Owner, wallet.Id)).TotalCount.ShouldBe(0);
    }

    /// <summary>Deleting an unknown id, or another wallet's contribution through this wallet, is not-found.</summary>
    [Fact]
    public async Task Delete_UnknownOrOtherWallet_Returns404()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        var other = await InvestmentsScenario.CreateWalletAsync(h.Owner, "IKE", kind: "IKE");
        var foreign = await CreateAsync(h.Owner, other.Id, "2026-09-01", "100");

        var unknown = await h.Owner.DeleteAsync($"/api/investments/wallets/{wallet.Id}/contributions/{Guid.NewGuid()}", Ct);
        var crossWallet = await h.Owner.DeleteAsync($"/api/investments/wallets/{wallet.Id}/contributions/{foreign.Id}", Ct);

        unknown.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        crossWallet.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await ListAsync(h.Owner, other.Id)).TotalCount.ShouldBe(1);
    }

    /// <summary>Another adult's private wallet: list, record and delete are all 404.</summary>
    [Fact]
    public async Task InvisibleWallet_Returns404Everywhere()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var hidden = await InvestmentsScenario.CreateWalletAsync(adult.Client, "Secret", "Private");
        var existing = await CreateAsync(adult.Client, hidden.Id, "2026-09-01", "100");

        var list = await h.Owner.GetAsync($"/api/investments/wallets/{hidden.Id}/contributions", Ct);
        var post = await PostAsync(h.Owner, hidden.Id, "2026-09-02", "1");
        var delete = await h.Owner.DeleteAsync($"/api/investments/wallets/{hidden.Id}/contributions/{existing.Id}", Ct);

        list.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        post.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        delete.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await ListAsync(adult.Client, hidden.Id)).TotalCount.ShouldBe(1);
    }

    /// <summary>Another adult on the owner's shared wallet can list, record and delete, including the owner's entries.</summary>
    [Fact]
    public async Task SharedWallet_OtherAdult_CanListRecordAndDelete()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var shared = await InvestmentsScenario.CreateWalletAsync(h.Owner, "Family IKE", kind: "IKE");
        var ownerEntry = await CreateAsync(h.Owner, shared.Id, "2026-09-01", "100");

        var list = await adult.Client.GetAsync($"/api/investments/wallets/{shared.Id}/contributions", Ct);
        var post = await PostAsync(adult.Client, shared.Id, "2026-09-02", "25", "Withdrawal");
        var delete = await adult.Client.DeleteAsync($"/api/investments/wallets/{shared.Id}/contributions/{ownerEntry.Id}", Ct);

        list.StatusCode.ShouldBe(HttpStatusCode.OK);
        post.StatusCode.ShouldBe(HttpStatusCode.Created);
        delete.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await ListAsync(h.Owner, shared.Id)).Items.ShouldHaveSingleItem()
            .ShouldBe(await post.Content.ReadFromJsonAsync<Contribution>(Ct));
    }

    /// <summary>The list is newest first and pages; several entries on one date are all kept.</summary>
    [Fact]
    public async Task List_PagesNewestFirst()
    {
        var h = await _scenario.NewHouseholdAsync();
        var wallet = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        await CreateAsync(h.Owner, wallet.Id, "2026-07-31", "100");
        await CreateAsync(h.Owner, wallet.Id, "2026-09-01", "300");
        await CreateAsync(h.Owner, wallet.Id, "2026-08-31", "200", "Withdrawal");
        await CreateAsync(h.Owner, wallet.Id, "2026-09-01", "50");

        var first = await ListAsync(h.Owner, wallet.Id, "?page=1&pageSize=3");
        var second = await ListAsync(h.Owner, wallet.Id, "?page=2&pageSize=3");

        first.TotalCount.ShouldBe(4);
        first.Items.Select(c => (c.Date, c.Direction, c.Amount)).ShouldBe([
            (new DateOnly(2026, 9, 1), "Deposit", "50.00"),
            (new DateOnly(2026, 9, 1), "Deposit", "300.00"),
            (new DateOnly(2026, 8, 31), "Withdrawal", "200.00"),
        ]);
        second.Items.ShouldHaveSingleItem().Amount.ShouldBe("100.00");
    }

    /// <summary>The composite foreign key stops a contribution pointing at a wallet in another household.</summary>
    [Fact]
    public async Task Database_RejectsCrossHouseholdContribution()
    {
        var h = await _scenario.NewHouseholdAsync();
        var created = await InvestmentsScenario.CreateWalletAsync(h.Owner, "XTB");
        await using var db = new InvestmentsDbContext(
            new DbContextOptionsBuilder<InvestmentsDbContext>().UseNpgsql(_fixture.ConnectionString).Options);
        var walletId = WalletId.From(created.Id);
        var wallet = await db.Wallets.SingleAsync(w => w.Id == walletId, Ct);
        Money.TryParse("10", out var amount).ShouldBeTrue();
        var contribution = global::Investments.Domain.Aggregates.Contribution.Record(
            ContributionId.New(), wallet, new DateOnly(2026, 9, 1), ContributionDirection.Deposit, amount, null,
            h.OwnerPersonId, "Owner", Guid.CreateVersion7(), new DateOnly(2026, 9, 12), TestClock.Now);
        db.Contributions.Add(contribution);
        db.Entry(contribution).Property(c => c.HouseholdId).CurrentValue = Guid.CreateVersion7();

        await Should.ThrowAsync<DbUpdateException>(() => db.SaveChangesAsync(Ct));
    }
}
