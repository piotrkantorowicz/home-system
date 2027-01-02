namespace Budget.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Budget.IntegrationTests.Infrastructure;
using Npgsql;

/// <summary>#1445 — the monthly plan over HTTP to PostgreSQL.</summary>
public sealed class BudgetPlanTests : IClassFixture<BudgetDatabaseFixture>
{
    private readonly BudgetDatabaseFixture _fixture;
    private readonly BudgetScenario _scenario;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public BudgetPlanTests(BudgetDatabaseFixture fixture)
    {
        _fixture = fixture;
        _scenario = new BudgetScenario(fixture.Factory);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static object Line(string category, string amount) => new { category, amount };

    private static Task<HttpResponseMessage> SaveAsync(
        HttpClient client, string month, object[] categories, int? revision = null, string scope = "shared", Guid? owner = null,
        string? income = null, string? contributions = null, string? toShared = null)
        => client.PutAsJsonAsync($"/api/budget/plans/{month}", new
        {
            scope,
            ownerPersonId = owner,
            expectedRevision = revision,
            expectedIncome = income,
            expectedContributions = contributions,
            toSharedCosts = toShared,
            categories,
        }, Ct);

    private static Task<HttpResponseMessage> CopyAsync(HttpClient client, string month, string scope = "shared", Guid? owner = null)
        => client.PostAsJsonAsync($"/api/budget/plans/{month}/copy-previous", new { scope, ownerPersonId = owner }, Ct);

    private static async Task<int?> RevisionAsync(Task<HttpResponseMessage> request)
    {
        var response = await request;
        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<SavedBody>(Ct))!.Revision;
    }

    private static Task<HttpResponseMessage> ReadAsync(HttpClient client, string month, string scope = "shared", Guid? owner = null)
        => client.GetAsync($"/api/budget/plans/{month}?scope={scope}{(owner is null ? "" : $"&ownerPersonId={owner}")}", Ct);

    private static async Task<PlanBody> PlanAsync(HttpClient client, string month, string scope = "shared", Guid? owner = null)
    {
        var response = await ReadAsync(client, month, scope, owner);
        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<PlanBody>(Ct))!;
    }

    private static async Task<Guid> SpendAsync(HttpClient client, Guid account, object[] lines, string amount, string on = "2026-10-05")
    {
        var response = await client.PostAsJsonAsync("/api/budget/expenses", new
        {
            clientRequestId = Guid.NewGuid(),
            accountId = account,
            amount,
            occurredOn = on,
            lines,
            fundingSource = "HouseholdFunds",
        }, Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<ExpenseBody>(Ct))!.ExpenseId;
    }

    private static async Task ReceiveAsync(HttpClient client, string amount, string visibility)
        => (await client.PostAsJsonAsync(
            "/api/budget/incomes", new { clientRequestId = Guid.NewGuid(), amount, receivedOn = "2026-10-01", source = "Work", visibility }, Ct)).EnsureSuccessStatusCode();

    /// <summary>
    /// Every actual is the number of the monthly summary: split expenses, refunds of an older purchase, voided
    /// expenses and an archived envelope included. Spending that nobody planned is there.
    /// </summary>
    [Fact]
    public async Task Get_ActualsEqualTheSummary()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var old = (await (await h.Owner.PostAsJsonAsync("/api/budget/accounts", new { name = "Old", visibility = "Household" }, Ct)).Content.ReadFromJsonAsync<IdBody>(Ct))!.Id;
        await SpendAsync(h.Owner, account, [Line("Groceries", "70.00"), Line("Health", "30.00")], "100.00");
        await SpendAsync(h.Owner, old, [Line("Groceries", "5.00")], "5.00");
        var september = await SpendAsync(h.Owner, account, [Line("Transport", "40.00")], "40.00", "2026-09-30");
        (await h.Owner.PostAsJsonAsync(
            $"/api/budget/expenses/{september}/refunds", new { clientRequestId = Guid.NewGuid(), expectedRevision = 1, amount = "15.00", receivedOn = "2026-10-02" }, Ct)).EnsureSuccessStatusCode();
        var wrong = await SpendAsync(h.Owner, account, [Line("Groceries", "999.00")], "999.00");
        (await h.Owner.PostAsJsonAsync(
            $"/api/budget/expenses/{wrong}/void", new { clientRequestId = Guid.NewGuid(), expectedRevision = 1, reason = "wrong" }, Ct)).EnsureSuccessStatusCode();
        (await h.Owner.PostAsJsonAsync($"/api/budget/accounts/{old}/archive", new { expectedRevision = 1 }, Ct)).EnsureSuccessStatusCode();
        await ReceiveAsync(h.Owner, "500.00", "Household");
        await RevisionAsync(SaveAsync(h.Owner, "2026-10", [Line("Groceries", "60.00"), Line("Education", "0.00")], income: "400.00", contributions: "100.00"));

        var plan = await PlanAsync(h.Owner, "2026-10");
        var summary = (await h.Owner.GetFromJsonAsync<SummaryBody>("/api/budget/summary?month=2026-10&scope=shared", Ct))!;

        plan.Categories.ShouldBe(
        [
            new("Groceries", "60.00", "75.00", "-15.00"), new("Education", "0.00", "0.00", "0.00"),
            new("Health", null, "30.00", null), new("Transport", null, "-15.00", null),
        ], ignoreOrder: true);
        summary.Categories.ShouldBe(plan.Categories.Where(c => c.Actual != "0.00").Select(c => new SummaryCategoryBody(c.Category, c.Actual)), ignoreOrder: true);
        (plan.Actual, plan.Income).ShouldBe((summary.TotalSpent, summary.Income));
        (plan.MoneyIn, plan.Planned, plan.ToAssign, plan.Actual, plan.Left, plan.Income).ShouldBe(("500.00", "60.00", "440.00", "90.00", "-30.00", "500.00"));
    }

    /// <summary>A month without a plan is answered, with no revision and nothing planned.</summary>
    [Fact]
    public async Task Get_WithoutAPlan_ShowsTheSpending()
    {
        var h = await _scenario.NewHouseholdAsync();
        await SpendAsync(h.Owner, await BudgetScenario.DefaultEnvelopeAsync(h.Owner), [Line("Health", "3.00")], "3.00");

        var plan = await PlanAsync(h.Owner, "2026-10");

        plan.ShouldBeEquivalentTo(new PlanBody(
            null, null, null, null, "0.00", "0.00", "0.00", "0.00", "3.00", "-3.00", [new("Health", null, "3.00", null)]));
    }

    /// <summary>Nobody's private income or plan reaches the shared plan, in any field.</summary>
    [Fact]
    public async Task Get_Shared_TellsNothingPrivate()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        await RevisionAsync(SaveAsync(h.Owner, "2026-10", [Line("Groceries", "10.00")], income: "20.00"));
        var before = await PlanAsync(h.Owner, "2026-10");

        await ReceiveAsync(h.Owner, "7000.00", "Personal");
        await ReceiveAsync(bea.Client, "8000.00", "Personal");
        await RevisionAsync(SaveAsync(bea.Client, "2026-10", [Line("Health", "1.00")], scope: "personal", income: "8000.00", toShared: "3000.00"));

        (await PlanAsync(h.Owner, "2026-10")).ShouldBeEquivalentTo(before);
        (await PlanAsync(bea.Client, "2026-10")).ShouldBeEquivalentTo(before);
        var own = await PlanAsync(bea.Client, "2026-10", "personal");
        (own.ExpectedIncome, own.ToSharedCosts, own.Income, own.ToAssign).ShouldBe(("8000.00", "3000.00", "8000.00", "4999.00"));
        (await PlanAsync(h.Owner, "2026-10", "personal")).ExpectedIncome.ShouldBeNull();
    }

    /// <summary>A whole save clears what it leaves out; an old revision, a missing one and one of a plan that is not there conflict.</summary>
    [Fact]
    public async Task Save_ChecksTheRevision()
    {
        var h = await _scenario.NewHouseholdAsync();
        (await SaveAsync(h.Owner, "2026-10", [], revision: 1)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await RevisionAsync(SaveAsync(h.Owner, "2026-10", [Line("Groceries", "10.00"), Line("Health", "5.00")], income: "20.00"))).ShouldBe(1);

        (await SaveAsync(h.Owner, "2026-10", [])).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await RevisionAsync(SaveAsync(h.Owner, "2026-10", [Line("Groceries", "11.00"), Line("Transport", "6.00")], revision: 1))).ShouldBe(2);
        (await SaveAsync(h.Owner, "2026-10", [], revision: 1)).StatusCode.ShouldBe(HttpStatusCode.Conflict);

        var plan = await PlanAsync(h.Owner, "2026-10");
        (plan.Revision, plan.ExpectedIncome).ShouldBe((2, null));
        plan.Categories.Select(c => (c.Category, c.Planned)).ShouldBe([("Groceries", "11.00"), ("Transport", "6.00")], ignoreOrder: true);
        (await PlanAsync(h.Owner, "2026-11")).Revision.ShouldBeNull();
    }

    /// <summary>Two first saves at the same moment: one wins, the other is told, and there is one plan. Also for the shared plan, which has no owner.</summary>
    [Theory]
    [InlineData("shared")]
    [InlineData("personal")]
    public async Task Save_TwoFirstSavesTogether_KeepOne(string scope)
    {
        var h = await _scenario.NewHouseholdAsync();

        var saves = await TogetherAsync(
            () => SaveAsync(h.Owner, "2026-10", [Line("Groceries", "1.00")], scope: scope),
            () => SaveAsync(h.Owner, "2026-10", [Line("Groceries", "2.00")], scope: scope));

        saves.Select(s => s.StatusCode).ShouldBe([HttpStatusCode.OK, HttpStatusCode.Conflict], ignoreOrder: true);
        (await PlanAsync(h.Owner, "2026-10", scope)).Revision.ShouldBe(1);
    }

    /// <summary>Two copies at the same moment both succeed and fill the month once.</summary>
    [Fact]
    public async Task Copy_TwiceTogether_FillsOnce()
    {
        var h = await _scenario.NewHouseholdAsync();
        await RevisionAsync(SaveAsync(h.Owner, "2026-09", [Line("Groceries", "1.00")]));

        var copies = await TogetherAsync(() => CopyAsync(h.Owner, "2026-10"), () => CopyAsync(h.Owner, "2026-10"));

        copies.ShouldAllBe(c => c.StatusCode == HttpStatusCode.OK);
        (await PlanAsync(h.Owner, "2026-10")).Revision.ShouldBe(1);
    }

    /// <summary>Copying fills only what is empty, a planned zero stays, and a second copy changes nothing.</summary>
    [Fact]
    public async Task Copy_FillsOnlyWhatIsEmpty()
    {
        var h = await _scenario.NewHouseholdAsync();
        await RevisionAsync(SaveAsync(h.Owner, "2026-12", [Line("Groceries", "10.00"), Line("Health", "20.00")], income: "100.00", contributions: "50.00"));
        await RevisionAsync(SaveAsync(h.Owner, "2027-01", [Line("Groceries", "0.00")], income: "90.00"));

        (await RevisionAsync(CopyAsync(h.Owner, "2027-01"))).ShouldBe(2);
        (await RevisionAsync(CopyAsync(h.Owner, "2027-01"))).ShouldBe(2);

        var plan = await PlanAsync(h.Owner, "2027-01");
        (plan.ExpectedIncome, plan.ExpectedContributions).ShouldBe(("90.00", "50.00"));
        plan.Categories.Select(c => (c.Category, c.Planned)).ShouldBe([("Groceries", "0.00"), ("Health", "20.00")], ignoreOrder: true);
    }

    /// <summary>An archived category is not copied; with nothing else to copy the month stays without a plan. Older months do not count.</summary>
    [Fact]
    public async Task Copy_LeavesOutArchivedCategoriesAndOlderMonths()
    {
        var h = await _scenario.NewHouseholdAsync();
        await RevisionAsync(SaveAsync(h.Owner, "2026-08", [Line("Groceries", "1.00")]));
        await RevisionAsync(SaveAsync(h.Owner, "2026-09", [Line("Health", "2.00")]));
        await ArchiveHealthAsync(h.Owner);

        (await RevisionAsync(CopyAsync(h.Owner, "2026-10"))).ShouldBeNull();
        (await RevisionAsync(CopyAsync(h.Owner, "2026-12"))).ShouldBeNull();

        (await PlanAsync(h.Owner, "2026-10")).Revision.ShouldBeNull();
    }

    /// <summary>A plan keeps a category that was archived later, but an archived or foreign one cannot be added.</summary>
    [Fact]
    public async Task Save_WithAnArchivedCategory_OnlyKeepsIt()
    {
        var h = await _scenario.NewHouseholdAsync();
        var other = await _scenario.NewHouseholdAsync();
        var created = await other.Owner.PostAsJsonAsync("/api/budget/categories", new { name = "Dog", icon = "paw-print", colour = "blue" }, Ct);
        var foreign = created.IsSuccessStatusCode
            ? (await created.Content.ReadFromJsonAsync<CategoryBody>(Ct))!.Code
            : throw new InvalidOperationException(await created.Content.ReadAsStringAsync(Ct));
        await RevisionAsync(SaveAsync(h.Owner, "2026-10", [Line("Health", "2.00")]));
        await ArchiveHealthAsync(h.Owner);

        (await RevisionAsync(SaveAsync(h.Owner, "2026-10", [Line("Health", "3.00")], revision: 1))).ShouldBe(2);
        (await SaveAsync(h.Owner, "2026-11", [Line("Health", "3.00")])).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await SaveAsync(h.Owner, "2026-11", [Line(foreign, "3.00")])).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
    }

    /// <summary>Spending over the plan is recorded as always.</summary>
    [Fact]
    public async Task Spend_OverThePlan_IsNotBlocked()
    {
        var h = await _scenario.NewHouseholdAsync();
        await RevisionAsync(SaveAsync(h.Owner, "2026-10", [Line("Health", "1.00")]));

        await SpendAsync(h.Owner, await BudgetScenario.DefaultEnvelopeAsync(h.Owner), [Line("Health", "50.00")], "50.00");

        (await PlanAsync(h.Owner, "2026-10")).Categories.Single().Left.ShouldBe("-49.00");
    }

    /// <summary>Plans follow income: shared for adults, own for the person, a managed member's for the adults.</summary>
    [Fact]
    public async Task Access_FollowsTheRoleRules()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        var child = await _scenario.MemberAsync(h, "Child");
        var guest = await _scenario.MemberAsync(h, "Guest");
        var kid = await BudgetScenario.ManagedChildAsync(h);
        object[] lines = [Line("Health", "1.00")];

        await RevisionAsync(SaveAsync(h.Owner, "2026-10", lines, scope: "personal", owner: kid, income: "5.00"));
        (await PlanAsync(bea.Client, "2026-10", "personal", kid)).ExpectedIncome.ShouldBe("5.00");
        await RevisionAsync(SaveAsync(child.Client, "2026-10", lines, scope: "personal"));

        await ShouldBeForbiddenAsync(bea.Client, "personal", h.OwnerPersonId);
        await ShouldBeForbiddenAsync(h.Owner, "personal", child.PersonId);
        await ShouldBeForbiddenAsync(child.Client, "shared", null);
        await ShouldBeForbiddenAsync(child.Client, "personal", kid);
        await ShouldBeForbiddenAsync(guest.Client, "shared", null);
        await ShouldBeForbiddenAsync(guest.Client, "personal", null);
    }

    /// <summary>Bad input is a validation error and saves nothing.</summary>
    [Theory]
    [InlineData("2026-13", "shared", "1.00", null, null)]
    [InlineData("2026-10", "everything", "1.00", null, null)]
    [InlineData("2026-10", "shared", "-1.00", null, null)]
    [InlineData("2026-10", "shared", "1.005", null, null)]
    [InlineData("2026-10", "shared", "1.00", null, "1.00")]
    [InlineData("2026-10", "personal", "1.00", "1.00", null)]
    public async Task Save_RejectsBadInput(string month, string scope, string amount, string? contributions, string? toShared)
    {
        var h = await _scenario.NewHouseholdAsync();

        var response = await SaveAsync(h.Owner, month, [Line("Health", amount)], scope: scope, contributions: contributions, toShared: toShared);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await PlanAsync(h.Owner, "2026-10")).Revision.ShouldBeNull();
    }

    /// <summary>One category twice, an unknown one, no list, and a misspelled field are refused as well.</summary>
    [Fact]
    public async Task Save_RejectsABadList()
    {
        var h = await _scenario.NewHouseholdAsync();

        (await SaveAsync(h.Owner, "2026-10", [Line("Health", "1.00"), Line("health", "2.00")])).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await SaveAsync(h.Owner, "2026-10", [Line("Nonsense", "1.00")])).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await SaveAsync(h.Owner, "2026-10", [null!])).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await h.Owner.PutAsJsonAsync("/api/budget/plans/2026-10", new { scope = "shared" }, Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await h.Owner.PutAsJsonAsync("/api/budget/plans/2026-10", new { scope = "personal", categories = Array.Empty<object>(), ownerPerson = Guid.NewGuid() }, Ct))
            .StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    private static async Task ShouldBeForbiddenAsync(HttpClient client, string scope, Guid? owner)
    {
        (await ReadAsync(client, "2026-10", scope, owner)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await SaveAsync(client, "2026-10", [], scope: scope, owner: owner)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await CopyAsync(client, "2026-10", scope, owner)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    private static async Task ArchiveHealthAsync(HttpClient client)
        => (await client.PostAsJsonAsync("/api/budget/categories/Health/archive", new { expectedRevision = 0 }, Ct)).EnsureSuccessStatusCode();

    /// <summary>Holds back writes to plans until both requests wait, so they overlap on every run.</summary>
    private async Task<HttpResponseMessage[]> TogetherAsync(Func<Task<HttpResponseMessage>> first, Func<Task<HttpResponseMessage>> second)
    {
        await using var database = new NpgsqlConnection(_fixture.BudgetConnectionString);
        await database.OpenAsync(Ct);
        await using var hold = await database.BeginTransactionAsync(Ct);
        await using (var block = new NpgsqlCommand("LOCK TABLE monthly_plans IN EXCLUSIVE MODE", database, hold))
            await block.ExecuteNonQueryAsync(Ct);

        Task<HttpResponseMessage>[] requests = [first(), second()];
        await using var watcher = new NpgsqlConnection(_fixture.BudgetConnectionString);
        await watcher.OpenAsync(Ct);
        await using var count = new NpgsqlCommand("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'", watcher);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(Ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(30));
        while ((long)(await count.ExecuteScalarAsync(timeout.Token))! < 2)
            await Task.Delay(TimeSpan.FromMilliseconds(20), timeout.Token);
        await hold.CommitAsync(Ct);

        return await Task.WhenAll(requests);
    }

    private sealed record IdBody(Guid Id);
    private sealed record ExpenseBody(Guid ExpenseId);
    private sealed record CategoryBody(string Code);
    private sealed record SavedBody(string Month, int? Revision);
    private sealed record PlanCategoryBody(string Category, string? Planned, string Actual, string? Left);
    private sealed record PlanBody(
        int? Revision, string? ExpectedIncome, string? ExpectedContributions, string? ToSharedCosts, string MoneyIn, string Planned, string ToAssign,
        string Income, string Actual, string Left, List<PlanCategoryBody> Categories);
    private sealed record SummaryCategoryBody(string Category, string Spent);
    private sealed record SummaryBody(string TotalSpent, string Income, List<SummaryCategoryBody> Categories);
}
