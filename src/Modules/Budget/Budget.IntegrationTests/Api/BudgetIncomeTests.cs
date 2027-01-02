namespace Budget.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Budget.IntegrationTests.Infrastructure;

/// <summary>Income over HTTP to PostgreSQL: who sees it, retries, history and the monthly totals.</summary>
public sealed class BudgetIncomeTests : IClassFixture<BudgetDatabaseFixture>
{
    private const string Url = "/api/budget/incomes";
    private readonly BudgetScenario _scenario;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public BudgetIncomeTests(BudgetDatabaseFixture fixture) => _scenario = new BudgetScenario(fixture.Factory);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static Task<HttpResponseMessage> PostAsync(
        HttpClient client, string amount = "100.00", string? visibility = null, Guid? owner = null, Guid? key = null, string date = "2026-10-10")
        => client.PostAsJsonAsync(Url, new
        {
            clientRequestId = key ?? Guid.NewGuid(),
            amount,
            receivedOn = date,
            source = "Work",
            visibility,
            ownerPersonId = owner,
        }, Ct);

    private static async Task<ResultBody> RecordAsync(
        HttpClient client, string amount = "100.00", string? visibility = null, Guid? owner = null, string date = "2026-10-10")
    {
        var response = await PostAsync(client, amount, visibility, owner, date: date);
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<ResultBody>(Ct))!;
    }

    private static Task<HttpResponseMessage> CorrectAsync(HttpClient client, Guid id, int revision = 1, Guid? key = null, string amount = "150.00")
        => client.PutAsJsonAsync($"{Url}/{id}", new
        {
            clientRequestId = key ?? Guid.NewGuid(),
            expectedRevision = revision,
            reason = "Typo",
            amount,
            receivedOn = "2026-10-11",
            source = "Bonus",
        }, Ct);

    private static Task<HttpResponseMessage> VoidAsync(HttpClient client, Guid id, int revision = 1, Guid? key = null)
        => client.PostAsJsonAsync($"{Url}/{id}/void", new { clientRequestId = key ?? Guid.NewGuid(), expectedRevision = revision, reason = "Duplicate" }, Ct);

    private static async Task<ListBody> ListAsync(HttpClient client, string query)
        => (await client.GetFromJsonAsync<ListBody>($"{Url}?{query}", Ct))!;

    private static async Task<SummaryBody> SummaryAsync(HttpClient client, string scope)
        => (await client.GetFromJsonAsync<SummaryBody>($"/api/budget/summary?month=2026-10&scope={scope}", Ct))!;

    /// <summary>Income is private unless the caller says otherwise, and no other adult finds it anywhere.</summary>
    [Fact]
    public async Task PrivateIncome_IsInvisibleToAnotherAdult()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var id = (await RecordAsync(adult.Client)).IncomeId;

        var own = (await adult.Client.GetFromJsonAsync<IncomeBody>($"{Url}/{id}", Ct))!;
        (own.Visibility, own.OwnerPersonId).ShouldBe(("Personal", adult.PersonId));

        (await ListAsync(h.Owner, "scope=shared")).TotalCount.ShouldBe(0);
        (await ListAsync(h.Owner, "scope=personal")).TotalCount.ShouldBe(0);
        (await SummaryAsync(h.Owner, "shared")).Income.ShouldBe("0.00");
        (await SummaryAsync(h.Owner, "personal")).Income.ShouldBe("0.00");
        (await h.Owner.GetAsync($"{Url}?scope=personal&ownerPersonId={adult.PersonId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await h.Owner.GetAsync($"{Url}/{id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await CorrectAsync(h.Owner, id)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await VoidAsync(h.Owner, id)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>Any adult may correct shared income; another household cannot even find it.</summary>
    [Fact]
    public async Task SharedIncome_BelongsToTheHouseholdsAdults()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var stranger = await _scenario.NewHouseholdAsync();
        var id = (await RecordAsync(h.Owner, visibility: "Household")).IncomeId;

        (await CorrectAsync(adult.Client, id)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await ListAsync(adult.Client, "scope=shared")).TotalAmount.ShouldBe("150.00");
        (await ListAsync(adult.Client, "scope=personal")).TotalCount.ShouldBe(0);

        (await stranger.Owner.GetAsync($"{Url}/{id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await VoidAsync(stranger.Owner, id, 2)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await ListAsync(stranger.Owner, "scope=shared")).TotalCount.ShouldBe(0);
    }

    /// <summary>A child records their own income and has no access to shared income; a guest has none at all.</summary>
    [Fact]
    public async Task ChildAndGuest_AreLimited()
    {
        var h = await _scenario.NewHouseholdAsync();
        var child = await _scenario.MemberAsync(h, "Child");
        var guest = await _scenario.MemberAsync(h, "Guest");
        var shared = (await RecordAsync(h.Owner, visibility: "Household")).IncomeId;

        await RecordAsync(child.Client, "20.00");
        (await ListAsync(child.Client, "scope=personal")).TotalAmount.ShouldBe("20.00");
        (await PostAsync(child.Client, visibility: "Household")).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await PostAsync(child.Client, owner: h.OwnerPersonId)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await child.Client.GetAsync($"{Url}?scope=shared", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await child.Client.GetAsync($"{Url}/{shared}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        (await PostAsync(guest.Client)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await guest.Client.GetAsync($"{Url}?scope=personal", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    /// <summary>An adult keeps a managed member's private income apart from their own.</summary>
    [Fact]
    public async Task ManagedMember_HasSeparateIncome()
    {
        var h = await _scenario.NewHouseholdAsync();
        var kid = await BudgetScenario.ManagedChildAsync(h);

        await RecordAsync(h.Owner, "30.00", owner: kid);

        (await ListAsync(h.Owner, $"scope=personal&ownerPersonId={kid}")).TotalAmount.ShouldBe("30.00");
        (await ListAsync(h.Owner, "scope=personal")).TotalCount.ShouldBe(0);
    }

    /// <summary>Each kind of change is applied once per key; the same key with other values is a conflict.</summary>
    [Fact]
    public async Task Retry_ReturnsTheOriginalResult()
    {
        var h = await _scenario.NewHouseholdAsync();
        var (create, correct, remove) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());

        var first = (await (await PostAsync(h.Owner, key: create)).Content.ReadFromJsonAsync<ResultBody>(Ct))!;
        var second = await PostAsync(h.Owner, key: create);
        second.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await second.Content.ReadFromJsonAsync<ResultBody>(Ct)).ShouldBe(first with { Created = false });
        (await PostAsync(h.Owner, "101.00", key: create)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await PostAsync(h.Owner, visibility: "Household", key: create)).StatusCode.ShouldBe(HttpStatusCode.Conflict);

        for (var i = 0; i < 2; i++)
        {
            var corrected = await CorrectAsync(h.Owner, first.IncomeId, key: correct);
            (await corrected.Content.ReadFromJsonAsync<ResultBody>(Ct))!.Revision.ShouldBe(2);
        }

        for (var i = 0; i < 2; i++)
        {
            var voided = await VoidAsync(h.Owner, first.IncomeId, 2, remove);
            (await voided.Content.ReadFromJsonAsync<ResultBody>(Ct))!.Revision.ShouldBe(3);
        }

        var history = (await h.Owner.GetFromJsonAsync<IncomeBody>($"{Url}/{first.IncomeId}", Ct))!.History!;
        history.Select(r => (r.Operation, r.Amount, r.Source, r.IsVoided)).ShouldBe(
            [("Create", "100.00", "Work", false), ("Update", "150.00", "Bonus", false), ("Void", "150.00", "Bonus", true)]);
        (await ListAsync(h.Owner, "scope=personal&includeVoided=true")).TotalCount.ShouldBe(1);
    }

    /// <summary>Submissions of one key at the same moment record income once.</summary>
    [Fact]
    public async Task ConcurrentRetries_RecordOnce()
    {
        var h = await _scenario.NewHouseholdAsync();
        var key = Guid.NewGuid();

        var responses = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => PostAsync(h.Owner, key: key)));

        responses.Count(r => r.StatusCode == HttpStatusCode.Created).ShouldBe(1);
        responses.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(5);
        (await ListAsync(h.Owner, "scope=personal")).TotalCount.ShouldBe(1);
    }

    /// <summary>Two corrections from the same revision: one wins, the other is a conflict.</summary>
    [Fact]
    public async Task ConcurrentCorrections_OneWins()
    {
        var h = await _scenario.NewHouseholdAsync();
        var id = (await RecordAsync(h.Owner)).IncomeId;

        var responses = await Task.WhenAll(CorrectAsync(h.Owner, id, amount: "1.00"), CorrectAsync(h.Owner, id, amount: "2.00"));

        responses.Select(r => r.StatusCode).ShouldBe([HttpStatusCode.OK, HttpStatusCode.Conflict], ignoreOrder: true);
    }

    /// <summary>A correction cannot carry private or shared, or an owner.</summary>
    /// <param name="field">The field that is not accepted.</param>
    [Theory]
    [InlineData("visibility")]
    [InlineData("ownerPersonId")]
    public async Task Correction_CannotChangeWhoSeesIt(string field)
    {
        var h = await _scenario.NewHouseholdAsync();
        var id = (await RecordAsync(h.Owner)).IncomeId;
        var body = new Dictionary<string, object>
        {
            ["clientRequestId"] = Guid.NewGuid(),
            ["expectedRevision"] = 1,
            ["reason"] = "Share it",
            ["amount"] = "100.00",
            ["receivedOn"] = "2026-10-10",
            ["source"] = "Work",
            [field] = field == "visibility" ? "Household" : Guid.NewGuid(),
        };

        (await h.Owner.PutAsJsonAsync($"{Url}/{id}", body, Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        var income = (await h.Owner.GetFromJsonAsync<IncomeBody>($"{Url}/{id}", Ct))!;
        (income.Visibility, income.Revision).ShouldBe(("Personal", 1));
    }

    /// <summary>The month's totals count each scope's own live income by its date, and settling up is the same as before.</summary>
    [Fact]
    public async Task Summary_AddsIncome_AndSettlementStaysTheSame()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        (await h.Owner.PostAsJsonAsync("/api/budget/expenses", new
        {
            clientRequestId = Guid.NewGuid(),
            accountId = account,
            amount = "250.10",
            occurredOn = "2026-10-05",
            category = "Groceries",
            fundingSource = "Individual",
            paidByPersonId = h.OwnerPersonId,
            participantIds = new[] { h.OwnerPersonId, adult.PersonId },
        }, Ct)).StatusCode.ShouldBe(HttpStatusCode.Created);
        var before = await h.Owner.GetStringAsync("/api/budget/settlement", Ct);

        await RecordAsync(h.Owner, "200.05", "Household", date: "2026-10-01");
        await RecordAsync(h.Owner, "0.01", "Household", date: "2026-10-31");
        await RecordAsync(h.Owner, "999.00", "Household", date: "2026-09-30");
        await RecordAsync(h.Owner, "999.00", "Household", date: "2026-11-01");
        await RecordAsync(h.Owner, "70.00");
        await VoidAsync(h.Owner, (await RecordAsync(h.Owner, "999.00", "Household")).IncomeId);

        var shared = await SummaryAsync(h.Owner, "shared");
        (shared.Income, shared.TotalSpent, shared.Difference).ShouldBe(("200.06", "250.10", "-50.04"));
        var own = await SummaryAsync(h.Owner, "personal");
        (own.Income, own.TotalSpent, own.Difference).ShouldBe(("70.00", "0.00", "70.00"));
        (await h.Owner.GetStringAsync("/api/budget/settlement", Ct)).ShouldBe(before);
    }

    /// <summary>The list is newest first, filtered by date, and its total covers every page.</summary>
    [Fact]
    public async Task List_PagesAndFilters()
    {
        var h = await _scenario.NewHouseholdAsync();
        foreach (var day in new[] { "2026-10-02", "2026-10-04", "2026-10-03", "2026-10-09" })
            await RecordAsync(h.Owner, "10.00", date: day);

        var page = await ListAsync(h.Owner, "scope=personal&from=2026-10-02&to=2026-10-04&pageSize=2");

        page.Items.Select(i => i.ReceivedOn).ShouldBe([new DateOnly(2026, 10, 4), new DateOnly(2026, 10, 3)]);
        (page.TotalCount, page.TotalAmount).ShouldBe((3, "30.00"));
    }

    /// <summary>Bad input is a 400 and records nothing.</summary>
    /// <param name="amount">The amount.</param>
    /// <param name="visibility">Who can see it.</param>
    [Theory]
    [InlineData("0", null)]
    [InlineData("-5", null)]
    [InlineData("1.234", null)]
    [InlineData("10", "Everyone")]
    public async Task Create_Invalid_IsRefused(string amount, string? visibility)
    {
        var h = await _scenario.NewHouseholdAsync();

        (await PostAsync(h.Owner, amount, visibility)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await h.Owner.GetAsync(Url, Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest); // the scope has no default

        (await ListAsync(h.Owner, "scope=personal")).TotalCount.ShouldBe(0);
    }

    private sealed record ResultBody(Guid IncomeId, int Revision, bool Created);
    private sealed record RevisionBody(string Operation, string Amount, string Source, bool IsVoided);
    private sealed record IncomeBody(
        Guid Id, string Amount, DateOnly ReceivedOn, string Visibility, Guid? OwnerPersonId, int Revision, List<RevisionBody>? History);
    private sealed record ListBody(List<IncomeBody> Items, int TotalCount, string TotalAmount);
    private sealed record SummaryBody(string TotalSpent, string Income, string Difference);
}
