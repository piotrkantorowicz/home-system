namespace Budget.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Budget.IntegrationTests.Infrastructure;

/// <summary>Recurring expenses over HTTP to PostgreSQL: who sees them, and that a date gives at most one expense.</summary>
public sealed class BudgetRecurringExpenseTests : IClassFixture<BudgetDatabaseFixture>
{
    private const string Url = "/api/budget/recurring-expenses";
    private readonly BudgetScenario _scenario;
    private readonly string _connectionString;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public BudgetRecurringExpenseTests(BudgetDatabaseFixture fixture)
    {
        _scenario = new BudgetScenario(fixture.Factory);
        _connectionString = fixture.BudgetConnectionString;
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // The test host's today is 2026-09-12.
    private static Task<HttpResponseMessage> PostAsync(
        HttpClient client, Guid account, Guid? payer = null, string amount = "50.00", string startsOn = "2026-08-10", Guid? key = null,
        string interval = "Month", string category = "Health", bool personal = false)
        => client.PostAsJsonAsync(Url, new
        {
            clientRequestId = key ?? Guid.NewGuid(),
            accountId = account,
            amount,
            category,
            interval,
            startsOn,
            fundingSource = payer is null && !personal ? "HouseholdFunds" : "Individual",
            paidByPersonId = payer,
            participantIds = payer is { } p ? new[] { p } : null,
            description = "Gym",
            merchant = "Gym Ltd",
        }, Ct);

    private static async Task<RecurringBody> AddAsync(HttpClient client, Guid account, Guid? payer = null, bool personal = false)
    {
        var response = await PostAsync(client, account, payer, personal: personal);
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<RecurringBody>(Ct))!;
    }

    private static Task<HttpResponseMessage> ConfirmAsync(
        HttpClient client, Guid id, string dueOn = "2026-08-10", Guid? key = null, string? amount = null, string? occurredOn = null)
        => client.PostAsJsonAsync($"{Url}/{id}/entries/{dueOn}/confirm", new { clientRequestId = key ?? Guid.NewGuid(), amount, occurredOn }, Ct);

    private static Task<HttpResponseMessage> SkipAsync(HttpClient client, Guid id, string dueOn = "2026-08-10")
        => client.PostAsync($"{Url}/{id}/entries/{dueOn}/skip", null, Ct);

    private static Task<HttpResponseMessage> ChangeAsync(HttpClient client, Guid id, string action, int revision, string today = "2026-09-12")
        => client.PostAsJsonAsync($"{Url}/{id}/{action}", new { expectedRevision = revision, today }, Ct);

    private static async Task<List<(string DueOn, string Status)>> EntriesAsync(HttpClient client, string month = "2026-09", string scope = "shared")
        => [.. (await client.GetFromJsonAsync<List<EntryBody>>($"{Url}/entries?scope={scope}&month={month}", Ct))!.Select(e => (e.DueOn, e.Status))];

    private static async Task<List<RecurringBody>> ListAsync(HttpClient client, string scope)
        => (await client.GetFromJsonAsync<List<RecurringBody>>($"{Url}?scope={scope}", Ct))!;

    private static async Task<ExpenseBody> ExpenseAsync(HttpClient client, HttpResponseMessage confirmed)
    {
        confirmed.IsSuccessStatusCode.ShouldBeTrue(await confirmed.Content.ReadAsStringAsync(Ct));
        var id = (await confirmed.Content.ReadFromJsonAsync<ResultBody>(Ct))!.ExpenseId;
        return (await client.GetFromJsonAsync<ExpenseBody>($"/api/budget/expenses/{id}", Ct))!;
    }

    private static async Task<string> SpentAsync(HttpClient client, string month)
        => (await client.GetFromJsonAsync<SummaryBody>($"/api/budget/summary?month={month}&scope=shared", Ct))!.TotalSpent;

    private static async Task<Guid> EnvelopeAsync(HttpClient client, string visibility)
    {
        var response = await client.PostAsJsonAsync("/api/budget/accounts", new { name = $"Own {Guid.NewGuid():N}"[..12], visibility }, Ct);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<IdBody>(Ct))!.Id;
    }

    /// <summary>A due entry is listed but is not spending; confirming it records the planned expense, and only then it counts.</summary>
    [Fact]
    public async Task Confirm_RecordsThePlannedExpense_AndOnlyThenItCounts()
    {
        var h = await _scenario.NewHouseholdAsync();
        var settlement = await h.Owner.GetStringAsync("/api/budget/settlement", Ct);
        var added = await AddAsync(h.Owner, await BudgetScenario.DefaultEnvelopeAsync(h.Owner), h.OwnerPersonId);

        (await EntriesAsync(h.Owner)).ShouldBe([("2026-08-10", "Undecided"), ("2026-09-10", "Undecided")]);
        (await SpentAsync(h.Owner, "2026-08")).ShouldBe("0.00");
        (await h.Owner.GetStringAsync("/api/budget/settlement", Ct)).ShouldBe(settlement);

        var confirmed = await ConfirmAsync(h.Owner, added.Id);

        confirmed.StatusCode.ShouldBe(HttpStatusCode.Created);
        var expense = await ExpenseAsync(h.Owner, confirmed);
        (expense.Amount, expense.Category, expense.OccurredOn, expense.Description, expense.Merchant, expense.PaidByPersonId)
            .ShouldBe(("50.00", "Health", "2026-08-10", "Gym", "Gym Ltd", h.OwnerPersonId));
        (await SpentAsync(h.Owner, "2026-08")).ShouldBe("50.00");
        (await EntriesAsync(h.Owner)).ShouldBe([("2026-09-10", "Undecided")]);
        (await EntriesAsync(h.Owner, "2026-08")).ShouldBe([("2026-08-10", "Confirmed")]);
    }

    /// <summary>Values sent with the confirmation count for this time only; an empty text clears it.</summary>
    [Fact]
    public async Task Confirm_WithOtherValues_LeavesTheRecurringExpenseAlone()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var added = await AddAsync(h.Owner, await BudgetScenario.DefaultEnvelopeAsync(h.Owner), h.OwnerPersonId);

        var confirmed = await adult.Client.PostAsJsonAsync($"{Url}/{added.Id}/entries/2026-08-10/confirm", new
        {
            clientRequestId = Guid.NewGuid(),
            amount = "61.20",
            occurredOn = "2026-08-12",
            category = "Other",
            fundingSource = "Individual",
            paidByPersonId = adult.PersonId,
            participantIds = new[] { h.OwnerPersonId, adult.PersonId },
            merchant = "",
        }, Ct);

        var expense = await ExpenseAsync(h.Owner, confirmed);
        (expense.Amount, expense.Category, expense.OccurredOn, expense.Description, expense.Merchant, expense.PaidByPersonId)
            .ShouldBe(("61.20", "Other", "2026-08-12", "Gym", null, adult.PersonId));
        var now = (await ListAsync(h.Owner, "shared")).Single();
        (now.Amount, now.Category, now.Merchant, now.Revision).ShouldBe(("50.00", "Health", "Gym Ltd", 1));
    }

    /// <summary>A retry returns its own expense; another person, another key and another date do not get a second one.</summary>
    [Fact]
    public async Task Confirm_TwiceForOneDate_RecordsOneExpense()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var id = (await AddAsync(h.Owner, await BudgetScenario.DefaultEnvelopeAsync(h.Owner))).Id;
        var key = Guid.NewGuid();
        var first = (await (await ConfirmAsync(h.Owner, id, key: key)).Content.ReadFromJsonAsync<ResultBody>(Ct))!;

        var retry = await ConfirmAsync(h.Owner, id, key: key);

        retry.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await retry.Content.ReadFromJsonAsync<ResultBody>(Ct)).ShouldBe(first with { Created = false });
        (await ConfirmAsync(h.Owner, id, key: key, amount: "1.00")).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await ConfirmAsync(h.Owner, id, "2026-09-10", key)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await ConfirmAsync(h.Owner, id, "2026-09-10", key, occurredOn: "2026-08-10")).StatusCode.ShouldBe(HttpStatusCode.Conflict); // the same expense, another entry
        (await ConfirmAsync(adult.Client, id)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await SkipAsync(adult.Client, id)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await SpentAsync(h.Owner, "2026-08")).ShouldBe("50.00");
    }

    /// <summary>A retry also returns its expense after an edit, a move and the archiving of the envelope that was chosen.</summary>
    [Fact]
    public async Task Confirm_RetryAfterChanges_ReturnsTheSameExpense()
    {
        var h = await _scenario.NewHouseholdAsync();
        var (account, other, third) = (
            await BudgetScenario.DefaultEnvelopeAsync(h.Owner), await EnvelopeAsync(h.Owner, "Household"), await EnvelopeAsync(h.Owner, "Household"));
        var added = await AddAsync(h.Owner, account, h.OwnerPersonId);
        var (plain, chosen) = (Guid.NewGuid(), Guid.NewGuid());
        async Task<(HttpStatusCode, Guid)> Confirm(string dueOn, Guid key, Guid? target)
        {
            var response = await h.Owner.PostAsJsonAsync(
                $"{Url}/{added.Id}/entries/{dueOn}/confirm", new { clientRequestId = key, accountId = target, description = target is null ? null : "once" }, Ct);
            response.IsSuccessStatusCode.ShouldBeTrue(await response.Content.ReadAsStringAsync(Ct));
            return (response.StatusCode, (await response.Content.ReadFromJsonAsync<ResultBody>(Ct))!.ExpenseId);
        }

        var (_, first) = await Confirm("2026-08-10", plain, null);
        var (_, second) = await Confirm("2026-09-10", chosen, other);
        (await PutAsync(h.Owner, added, third, "70.00")).EnsureSuccessStatusCode();
        (await h.Owner.PostAsJsonAsync($"/api/budget/accounts/{other}/archive", new { expectedRevision = 1 }, Ct)).EnsureSuccessStatusCode();

        (await Confirm("2026-08-10", plain, null)).ShouldBe((HttpStatusCode.OK, first));
        (await Confirm("2026-09-10", chosen, other)).ShouldBe((HttpStatusCode.OK, second));
        (await h.Owner.GetFromJsonAsync<ExpenseBody>($"/api/budget/expenses/{second}", Ct))!.Description.ShouldBe("once");
        (await ConfirmAsync(h.Owner, added.Id, key: plain, amount: "70.00")).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        var twin = await AddAsync(h.Owner, account, h.OwnerPersonId);
        (await ConfirmAsync(h.Owner, twin.Id, key: plain)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    /// <summary>A confirmation cannot put the expense where other people see it, nor name another payer for a private one.</summary>
    [Fact]
    public async Task Confirm_OtherVisibilityOrPayer_IsRefused()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var (shared, mine) = (await BudgetScenario.DefaultEnvelopeAsync(h.Owner), await EnvelopeAsync(h.Owner, "Personal"));
        var open = (await AddAsync(h.Owner, shared)).Id;
        var hidden = (await AddAsync(h.Owner, mine, personal: true)).Id;
        Task<HttpResponseMessage> Confirm(Guid id, Guid? account, Guid? payer)
            => h.Owner.PostAsJsonAsync(
                $"{Url}/{id}/entries/2026-08-10/confirm", new { clientRequestId = Guid.NewGuid(), accountId = account, paidByPersonId = payer }, Ct);

        (await Confirm(open, mine, h.OwnerPersonId)).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await Confirm(open, mine, null)).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await h.Owner.PostAsJsonAsync($"{Url}/{hidden}/entries/2026-08-10/confirm", new
        {
            clientRequestId = Guid.NewGuid(),
            accountId = shared,
            fundingSource = "HouseholdFunds",
        }, Ct)).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await Confirm(hidden, null, adult.PersonId)).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await Confirm(hidden, null, h.OwnerPersonId)).StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    /// <summary>A date that is left out is a 400, and nothing changes.</summary>
    [Fact]
    public async Task MissingDate_IsA400()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var id = (await AddAsync(h.Owner, account)).Id;

        foreach (var action in new[] { "end", "pause", "resume" })
            (await h.Owner.PostAsJsonAsync($"{Url}/{id}/{action}", new { expectedRevision = 1 }, Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest, action);
        (await h.Owner.PostAsJsonAsync(
            Url, new { clientRequestId = Guid.NewGuid(), accountId = account, amount = "5.00", category = "Health", interval = "Month" }, Ct))
            .StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        (await ListAsync(h.Owner, "shared")).Single().Revision.ShouldBe(1);
        (await EntriesAsync(h.Owner)).Count.ShouldBe(2);
    }

    /// <summary>An archived category cannot be chosen for a new one or in an edit, but one that is there can stay.</summary>
    [Fact]
    public async Task ArchivedCategory_CannotBeChosen()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var other = await (await PostAsync(h.Owner, account, category: "Other")).Content.ReadFromJsonAsync<RecurringBody>(Ct);
        var health = await AddAsync(h.Owner, account);
        (await h.Owner.PostAsJsonAsync("/api/budget/categories/Health/archive", new { expectedRevision = 0 }, Ct)).EnsureSuccessStatusCode();

        (await PostAsync(h.Owner, account)).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await PutAsync(h.Owner, other!, account)).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await PutAsync(h.Owner, health, account)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    /// <summary>The same new recurring expense twice at once is stored once.</summary>
    [Fact]
    public async Task Create_SameRequestAtOnce_StoresOne()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var key = Guid.NewGuid();

        var (first, second) = await RequestRace.OnRecurringExpensesAsync(
            _connectionString, () => PostAsync(h.Owner, account, key: key), () => PostAsync(h.Owner, account, key: key), Ct);

        (first.StatusCode, second.StatusCode).ShouldBe((HttpStatusCode.Created, HttpStatusCode.OK));
        (await ListAsync(h.Owner, "shared")).Count.ShouldBe(1);
    }

    /// <summary>One key for two recurring expenses at once records one expense; the other request is a conflict.</summary>
    [Fact]
    public async Task Confirm_OneKeyForTwoAtOnce_RecordsOneExpense()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var (one, two) = ((await AddAsync(h.Owner, account)).Id, (await AddAsync(h.Owner, account)).Id);
        var key = Guid.NewGuid();

        var (first, second) = await RequestRace.OnRecurringEntriesAsync(
            _connectionString, () => ConfirmAsync(h.Owner, one, key: key), () => ConfirmAsync(h.Owner, two, key: key), Ct);

        (first.StatusCode, second.StatusCode).ShouldBe((HttpStatusCode.Created, HttpStatusCode.Conflict));
        (await SpentAsync(h.Owner, "2026-08")).ShouldBe("50.00");
    }

    /// <summary>Two people confirm the same date at the same moment: one expense, and the other hears that it was decided.</summary>
    [Fact]
    public async Task Confirm_ByTwoPeopleAtOnce_RecordsOneExpense()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var id = (await AddAsync(h.Owner, await BudgetScenario.DefaultEnvelopeAsync(h.Owner))).Id;

        var (first, second) = await RequestRace.OnRecurringEntriesAsync(
            _connectionString, () => ConfirmAsync(h.Owner, id), () => ConfirmAsync(adult.Client, id), Ct);

        (first.StatusCode, second.StatusCode).ShouldBe((HttpStatusCode.Created, HttpStatusCode.Conflict));
        (await SpentAsync(h.Owner, "2026-08")).ShouldBe("50.00");
    }

    /// <summary>The same request twice at once gives one expense and two equal answers.</summary>
    [Fact]
    public async Task Confirm_SameRequestAtOnce_ReturnsOneExpense()
    {
        var h = await _scenario.NewHouseholdAsync();
        var id = (await AddAsync(h.Owner, await BudgetScenario.DefaultEnvelopeAsync(h.Owner))).Id;
        var key = Guid.NewGuid();

        var (first, second) = await RequestRace.OnRecurringEntriesAsync(
            _connectionString, () => ConfirmAsync(h.Owner, id, key: key), () => ConfirmAsync(h.Owner, id, key: key), Ct);

        (first.StatusCode, second.StatusCode).ShouldBe((HttpStatusCode.Created, HttpStatusCode.OK));
        (await SpentAsync(h.Owner, "2026-08")).ShouldBe("50.00");
    }

    /// <summary>A skipped date records nothing and stays skipped; skipping again is fine, confirming is not.</summary>
    [Fact]
    public async Task Skip_IsRepeatableAndFinal()
    {
        var h = await _scenario.NewHouseholdAsync();
        var id = (await AddAsync(h.Owner, await BudgetScenario.DefaultEnvelopeAsync(h.Owner))).Id;

        (await SkipAsync(h.Owner, id)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await SkipAsync(h.Owner, id)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await ConfirmAsync(h.Owner, id)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await SkipAsync(h.Owner, id, "2026-08-11")).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);

        (await EntriesAsync(h.Owner, "2026-08")).ShouldBe([("2026-08-10", "Skipped")]);
        (await SpentAsync(h.Owner, "2026-08")).ShouldBe("0.00");
    }

    /// <summary>Voiding the expense does not make the entry due again.</summary>
    [Fact]
    public async Task VoidedExpense_LeavesItsEntryDecided()
    {
        var h = await _scenario.NewHouseholdAsync();
        var id = (await AddAsync(h.Owner, await BudgetScenario.DefaultEnvelopeAsync(h.Owner))).Id;
        var expense = await ExpenseAsync(h.Owner, await ConfirmAsync(h.Owner, id));

        (await h.Owner.PostAsJsonAsync(
            $"/api/budget/expenses/{expense.Id}/void", new { clientRequestId = Guid.NewGuid(), expectedRevision = 1, reason = "Not paid" }, Ct))
            .EnsureSuccessStatusCode();

        (await EntriesAsync(h.Owner, "2026-08")).ShouldBe([("2026-08-10", "Confirmed")]);
        (await ConfirmAsync(h.Owner, id)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await SpentAsync(h.Owner, "2026-08")).ShouldBe("0.00");
    }

    /// <summary>A recurring expense in a private envelope does not exist for anybody else.</summary>
    [Fact]
    public async Task PrivateOne_IsUnknownToAnotherAdult()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var stranger = await _scenario.NewHouseholdAsync();
        var added = await AddAsync(h.Owner, await EnvelopeAsync(h.Owner, "Personal"), personal: true);

        foreach (var other in new[] { adult.Client, stranger.Owner })
        {
            (await ConfirmAsync(other, added.Id)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
            (await SkipAsync(other, added.Id)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
            (await ChangeAsync(other, added.Id, "pause", 1)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
            (await PutAsync(other, added, added.AccountId)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
            (await ListAsync(other, "personal")).ShouldBeEmpty();
            (await ListAsync(other, "shared")).ShouldBeEmpty();
            (await EntriesAsync(other, scope: "personal")).ShouldBeEmpty();
        }

        (await adult.Client.GetAsync($"{Url}?scope=personal&ownerPersonId={h.OwnerPersonId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await ListAsync(h.Owner, "personal")).Single().Id.ShouldBe(added.Id);
    }

    /// <summary>Pausing keeps the due entries, resuming goes on, and a stale revision is a conflict.</summary>
    [Fact]
    public async Task PauseResumeEnd_ChangeWhatFallsDue()
    {
        var h = await _scenario.NewHouseholdAsync();
        var id = (await AddAsync(h.Owner, await BudgetScenario.DefaultEnvelopeAsync(h.Owner))).Id;

        (await ChangeAsync(h.Owner, id, "pause", 1)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await EntriesAsync(h.Owner, "2026-11")).Select(e => e.DueOn).ShouldBe(["2026-08-10", "2026-09-10"]);
        (await ChangeAsync(h.Owner, id, "resume", 1)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await ChangeAsync(h.Owner, id, "resume", 2)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await EntriesAsync(h.Owner, "2026-10")).Count.ShouldBe(3);

        var ended = await h.Owner.PostAsJsonAsync($"{Url}/{id}/end", new { expectedRevision = 3, endsOn = "2026-09-09" }, Ct);

        ended.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await EntriesAsync(h.Owner, "2026-11")).ShouldBe([("2026-08-10", "Undecided")]);
    }

    /// <summary>An edit changes every undecided entry and replaces payer and participants.</summary>
    [Fact]
    public async Task Update_AppliesToUndecidedEntries()
    {
        var h = await _scenario.NewHouseholdAsync();
        var adult = await _scenario.MemberAsync(h, "Adult");
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var added = await AddAsync(h.Owner, account, h.OwnerPersonId);

        (await PutAsync(adult.Client, added, account, "70.00", adult.PersonId)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await PutAsync(adult.Client, added, account)).StatusCode.ShouldBe(HttpStatusCode.Conflict);

        var now = (await ListAsync(h.Owner, "shared")).Single();
        (now.Amount, now.PaidByPersonId, now.Revision).ShouldBe(("70.00", adult.PersonId, 2));
        now.Participants.Select(p => p.PersonId).ShouldBe([adult.PersonId]);
        (await ExpenseAsync(h.Owner, await ConfirmAsync(h.Owner, added.Id))).Amount.ShouldBe("70.00");
    }

    /// <summary>An archived category or envelope has to be replaced to confirm; the entry stays due until then.</summary>
    [Fact]
    public async Task Confirm_WithArchivedCategoryOrEnvelope_AsksForAnother()
    {
        var h = await _scenario.NewHouseholdAsync();
        var (current, old) = (await BudgetScenario.DefaultEnvelopeAsync(h.Owner), await EnvelopeAsync(h.Owner, "Household"));
        var id = (await AddAsync(h.Owner, old)).Id;
        (await h.Owner.PostAsJsonAsync("/api/budget/categories/Health/archive", new { expectedRevision = 0 }, Ct)).EnsureSuccessStatusCode();
        (await ConfirmAsync(h.Owner, id)).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);

        (await h.Owner.PostAsJsonAsync($"/api/budget/accounts/{old}/archive", new { expectedRevision = 1 }, Ct)).EnsureSuccessStatusCode();
        (await ConfirmWithAsync(null)).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);

        (await EntriesAsync(h.Owner, "2026-08")).ShouldBe([("2026-08-10", "Undecided")]);
        (await ConfirmWithAsync(current)).StatusCode.ShouldBe(HttpStatusCode.Created);

        Task<HttpResponseMessage> ConfirmWithAsync(Guid? account)
            => h.Owner.PostAsJsonAsync(
                $"{Url}/{id}/entries/2026-08-10/confirm", new { clientRequestId = Guid.NewGuid(), accountId = account, category = "Other" }, Ct);
    }

    /// <summary>Adding is idempotent, and the key cannot be reused for something else.</summary>
    [Fact]
    public async Task Create_Retry_ReturnsTheSameRecord()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var key = Guid.NewGuid();
        var first = await PostAsync(h.Owner, account, key: key);

        var retry = await PostAsync(h.Owner, account, key: key, amount: "50");

        (first.StatusCode, retry.StatusCode).ShouldBe((HttpStatusCode.Created, HttpStatusCode.OK));
        (await retry.Content.ReadFromJsonAsync<RecurringBody>(Ct))!.Id.ShouldBe((await ListAsync(h.Owner, "shared")).Single().Id);
        (await PostAsync(h.Owner, account, key: key, amount: "51")).StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    /// <summary>Bad input is a 400, a broken rule a 422, and neither stores anything.</summary>
    [Fact]
    public async Task Create_Invalid_IsRefused()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);

        (await PostAsync(h.Owner, account, amount: "0")).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await PostAsync(h.Owner, account, interval: "3")).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await PostAsync(h.Owner, account, interval: "Week")).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await PostAsync(h.Owner, account, startsOn: "2025-09-10")).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await PostAsync(h.Owner, account, payer: Guid.NewGuid())).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await PostAsync(h.Owner, account, category: "unknown-one")).IsSuccessStatusCode.ShouldBeFalse();
        (await ListAsync(h.Owner, "shared")).ShouldBeEmpty();
        foreach (var month in new[] { "", "2027-10", "9999-12" }) // a year ahead is September 2027
            (await h.Owner.GetAsync($"{Url}/entries?scope=shared&month={month}", Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await h.Owner.GetAsync($"{Url}/entries?scope=shared&month=2027-09", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    private static Task<HttpResponseMessage> PutAsync(HttpClient client, RecurringBody current, Guid account, string amount = "60.00", Guid? payer = null)
        => client.PutAsJsonAsync($"{Url}/{current.Id}", new
        {
            expectedRevision = current.Revision,
            accountId = account,
            amount,
            category = "Health",
            fundingSource = payer is null ? "HouseholdFunds" : "Individual",
            paidByPersonId = payer,
            participantIds = payer is { } p ? new[] { p } : null,
        }, Ct);

    private sealed record IdBody(Guid Id);
    private sealed record PersonBody(Guid PersonId);
    private sealed record RecurringBody(
        Guid Id, Guid AccountId, string Amount, string Category, string? Merchant, Guid? PaidByPersonId, List<PersonBody> Participants, int Revision);
    private sealed record EntryBody(Guid RecurringExpenseId, string DueOn, string Status, Guid? ExpenseId);
    private sealed record ResultBody(Guid ExpenseId, int Revision, bool Created);
    private sealed record ExpenseBody(
        Guid Id, string Amount, string Category, string OccurredOn, string? Description, string? Merchant, Guid? PaidByPersonId);
    private sealed record SummaryBody(string TotalSpent);
}
