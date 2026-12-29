namespace Budget.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Budget.IntegrationTests.Infrastructure;
using Npgsql;

/// <summary>#982 — copying the previous month's limits: what is copied, for whom, and under concurrency.</summary>
public sealed class BudgetLimitCopyTests : IClassFixture<BudgetDatabaseFixture>
{
    private readonly BudgetDatabaseFixture _fixture;
    private readonly BudgetScenario _scenario;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public BudgetLimitCopyTests(BudgetDatabaseFixture fixture)
    {
        _fixture = fixture;
        _scenario = new BudgetScenario(fixture.Factory);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task SetLimitAsync(HttpClient client, Guid account, string month, string amount)
        => (await client.PutAsJsonAsync($"/api/budget/accounts/{account}/limits/{month}", new { amount }, Ct)).EnsureSuccessStatusCode();

    private static Task<HttpResponseMessage> CopyAsync(HttpClient client, string month, string scope = "shared", Guid? owner = null)
        => client.PostAsJsonAsync($"/api/budget/limits/{month}/copy-previous", new { scope, ownerPersonId = owner }, Ct);

    private static async Task<List<Limit>> CopiedAsync(HttpClient client, string month, string scope = "shared", Guid? owner = null)
    {
        var response = await CopyAsync(client, month, scope, owner);
        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<List<Limit>>(Ct))!;
    }

    private static async Task<List<Limit>> LimitsAsync(HttpClient client, string month)
        => (await client.GetFromJsonAsync<List<Limit>>($"/api/budget/limits?month={month}", Ct))!;

    private static async Task<Guid> EnvelopeAsync(HttpClient client, string name, string visibility = "Household", Guid? owner = null)
    {
        var response = await client.PostAsJsonAsync("/api/budget/accounts", new { name, visibility, ownerPersonId = owner }, Ct);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<Envelope>(Ct))!.Id;
    }

    /// <summary>The limit is copied as it was, zero included; spending does not change it.</summary>
    [Fact]
    public async Task Copy_UsesTheLimit_NotTheUnspentMoney()
    {
        var h = await _scenario.NewHouseholdAsync();
        var everyday = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var treats = await EnvelopeAsync(h.Owner, "Treats");
        await SetLimitAsync(h.Owner, everyday, "2026-12", "100.00");
        await SetLimitAsync(h.Owner, treats, "2026-12", "0.00");
        (await h.Owner.PostAsJsonAsync("/api/budget/expenses", new
        {
            clientRequestId = Guid.NewGuid(),
            accountId = everyday,
            amount = "40.00",
            occurredOn = "2026-12-05",
            category = "Groceries",
            fundingSource = "HouseholdFunds",
        }, Ct)).EnsureSuccessStatusCode();

        var copied = await CopiedAsync(h.Owner, "2027-01");

        copied.Select(l => (l.AccountId, l.Amount)).ShouldBe([(everyday, "100.00"), (treats, "0.00")], ignoreOrder: true);
        copied.ShouldAllBe(l => l.Month == "2027-01" && l.Revision == 1);
        (await LimitsAsync(h.Owner, "2027-01")).ShouldBe(copied, ignoreOrder: true);
        (await LimitsAsync(h.Owner, "2026-12")).Count.ShouldBe(2);
    }

    /// <summary>A limit already set keeps its amount and revision, and a second copy changes nothing.</summary>
    [Fact]
    public async Task Copy_NeverOverwrites()
    {
        var h = await _scenario.NewHouseholdAsync();
        var everyday = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var treats = await EnvelopeAsync(h.Owner, "Treats");
        await SetLimitAsync(h.Owner, everyday, "2026-09", "100.00");
        await SetLimitAsync(h.Owner, treats, "2026-09", "20.00");
        await SetLimitAsync(h.Owner, everyday, "2026-10", "7.00");

        (await CopiedAsync(h.Owner, "2026-10")).Single().AccountId.ShouldBe(treats);
        (await CopiedAsync(h.Owner, "2026-10")).ShouldBeEmpty();

        var kept = (await LimitsAsync(h.Owner, "2026-10")).Single(l => l.AccountId == everyday);
        kept.Amount.ShouldBe("7.00");
        kept.Revision.ShouldBe(1);
    }

    /// <summary>Only the month directly before counts, and an archived envelope gets no new limit.</summary>
    [Fact]
    public async Task Copy_SkipsOlderMonthsAndArchivedEnvelopes()
    {
        var h = await _scenario.NewHouseholdAsync();
        var everyday = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var old = await EnvelopeAsync(h.Owner, "Old trip");
        await SetLimitAsync(h.Owner, everyday, "2026-08", "100.00");
        await SetLimitAsync(h.Owner, old, "2026-09", "50.00");
        (await h.Owner.PostAsJsonAsync($"/api/budget/accounts/{old}/archive", new { expectedRevision = 1 }, Ct)).EnsureSuccessStatusCode();

        (await CopiedAsync(h.Owner, "2026-10")).ShouldBeEmpty();
        (await LimitsAsync(h.Owner, "2026-10")).ShouldBeEmpty();
    }

    /// <summary>One scope is copied: shared, the caller's own, or a managed member's — never another adult's.</summary>
    [Fact]
    public async Task Copy_StaysInsideTheChosenScope()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        var kid = await BudgetScenario.ManagedChildAsync(h);
        var shared = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var mine = await EnvelopeAsync(h.Owner, "Mine", "Personal");
        var beas = await EnvelopeAsync(bea.Client, "Bea's", "Personal");
        var kids = await EnvelopeAsync(h.Owner, "Kid's", "Personal", kid);
        await SetLimitAsync(h.Owner, shared, "2026-09", "1.00");
        await SetLimitAsync(h.Owner, mine, "2026-09", "2.00");
        await SetLimitAsync(bea.Client, beas, "2026-09", "3.00");
        await SetLimitAsync(h.Owner, kids, "2026-09", "4.00");

        (await CopiedAsync(h.Owner, "2026-10")).Single().AccountId.ShouldBe(shared);
        (await LimitsAsync(h.Owner, "2026-10")).Single().AccountId.ShouldBe(shared);

        (await CopiedAsync(h.Owner, "2026-10", "personal")).Single().AccountId.ShouldBe(mine);
        (await CopiedAsync(h.Owner, "2026-10", "personal", kid)).Single().AccountId.ShouldBe(kids);
        (await CopyAsync(h.Owner, "2026-10", "personal", bea.PersonId)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await LimitsAsync(bea.Client, "2026-10")).Select(l => l.AccountId).ShouldNotContain(beas);
    }

    /// <summary>A child copies their own limits only; a guest and an outsider get nothing.</summary>
    [Fact]
    public async Task Copy_FollowsTheRoleRules()
    {
        var h = await _scenario.NewHouseholdAsync();
        var child = await _scenario.MemberAsync(h, "Child");
        var guest = await _scenario.MemberAsync(h, "Guest");
        var shared = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var childs = await EnvelopeAsync(child.Client, "Pocket", "Personal");
        await SetLimitAsync(h.Owner, shared, "2026-09", "1.00");
        await SetLimitAsync(child.Client, childs, "2026-09", "5.00");

        (await CopyAsync(child.Client, "2026-10")).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await CopyAsync(child.Client, "2026-10", "personal", h.OwnerPersonId)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await CopyAsync(guest.Client, "2026-10", "personal")).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await CopiedAsync(child.Client, "2026-10", "personal")).Single().AccountId.ShouldBe(childs);
        (await LimitsAsync(h.Owner, "2026-10")).ShouldBeEmpty();

        var other = await _scenario.NewHouseholdAsync();
        (await CopiedAsync(other.Owner, "2026-10")).ShouldBeEmpty();
    }

    /// <summary>A bad month or scope is a validation error.</summary>
    [Theory]
    [InlineData("2026-13", "shared")]
    [InlineData("2026-10", "everything")]
    public async Task Copy_RejectsBadInput(string month, string scope)
    {
        var h = await _scenario.NewHouseholdAsync();

        (await CopyAsync(h.Owner, month, scope)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <summary>A misspelled owner must not be read as "my own": the request is refused and nothing is written.</summary>
    [Fact]
    public async Task Copy_RejectsAnUnknownMember()
    {
        var h = await _scenario.NewHouseholdAsync();
        var mine = await EnvelopeAsync(h.Owner, "Mine", "Personal");
        await SetLimitAsync(h.Owner, mine, "2026-09", "2.00");

        var response = await h.Owner.PostAsJsonAsync(
            "/api/budget/limits/2026-10/copy-previous", new { scope = "personal", ownerPerson = Guid.NewGuid() }, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await LimitsAsync(h.Owner, "2026-10")).ShouldBeEmpty();
    }

    /// <summary>
    /// Two adults pressing the button together: both succeed and each envelope is copied once. Writes to the
    /// table are held back until both requests are waiting, so they overlap on every run.
    /// </summary>
    [Fact]
    public async Task Copy_Concurrently_WritesEachLimitOnce()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        await SetLimitAsync(h.Owner, await BudgetScenario.DefaultEnvelopeAsync(h.Owner), "2026-09", "1.00");
        await SetLimitAsync(h.Owner, await EnvelopeAsync(h.Owner, "Treats"), "2026-09", "2.00");

        await using var database = new NpgsqlConnection(_fixture.BudgetConnectionString);
        await database.OpenAsync(Ct);
        await using var hold = await database.BeginTransactionAsync(Ct);
        await using (var block = new NpgsqlCommand("LOCK TABLE monthly_limits IN EXCLUSIVE MODE", database, hold))
            await block.ExecuteNonQueryAsync(Ct);

        Task<List<Limit>>[] copies = [CopiedAsync(h.Owner, "2026-10"), CopiedAsync(bea.Client, "2026-10")];
        await WaitForBlockedAsync(2);
        await hold.CommitAsync(Ct);
        var results = await Task.WhenAll(copies);

        results.Select(r => r.Count).ShouldBe([2, 0], ignoreOrder: true);
        (await LimitsAsync(h.Owner, "2026-10")).Count.ShouldBe(2);
    }

    private async Task WaitForBlockedAsync(int sessions)
    {
        await using var database = new NpgsqlConnection(_fixture.BudgetConnectionString);
        await database.OpenAsync(Ct);
        await using var count = new NpgsqlCommand("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'", database);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(Ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(30));
        while ((long)(await count.ExecuteScalarAsync(timeout.Token))! < sessions)
            await Task.Delay(TimeSpan.FromMilliseconds(20), timeout.Token);
    }

    private sealed record Limit(Guid AccountId, string Month, string Amount, int Revision);
    private sealed record Envelope(Guid Id);
}
