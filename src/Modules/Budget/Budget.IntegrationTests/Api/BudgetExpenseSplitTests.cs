namespace Budget.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Budget.IntegrationTests.Infrastructure;
using global::Budget.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

/// <summary>#1438 — one expense in several categories, and the merchant, over HTTP to PostgreSQL.</summary>
public sealed class BudgetExpenseSplitTests : IClassFixture<BudgetDatabaseFixture>
{
    private readonly BudgetDatabaseFixture _databases;
    private readonly BudgetScenario _scenario;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public BudgetExpenseSplitTests(BudgetDatabaseFixture fixture)
    {
        _databases = fixture;
        _scenario = new BudgetScenario(fixture.Factory);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static readonly object[] GroceriesAndHealth = [Line("Groceries", "70.00"), Line("Health", "30.00")];

    private static object Line(string category, string amount) => new { category, amount };

    /// <summary>A request with only the members that are not <see langword="null"/>, as a client that does not know the others sends it.</summary>
    private static Dictionary<string, object> Body(
        Guid? accountId = null, string amount = "100.00", string? category = null, object[]? lines = null, string? merchant = null, int? expected = null,
        Guid? requestId = null, string occurredOn = "2026-10-01")
        => new Dictionary<string, object?>
        {
            ["clientRequestId"] = requestId ?? Guid.NewGuid(),
            ["accountId"] = accountId,
            ["amount"] = amount,
            ["occurredOn"] = occurredOn,
            ["category"] = category,
            ["lines"] = lines,
            ["merchant"] = merchant,
            ["fundingSource"] = "HouseholdFunds",
            ["expectedRevision"] = expected,
            ["reason"] = expected is null ? null : "typo",
        }.Where(f => f.Value is not null).ToDictionary(f => f.Key, f => f.Value!);

    private static async Task<Guid> CreateAsync(HttpClient client, Dictionary<string, object> body)
    {
        var response = await client.PostAsJsonAsync("/api/budget/expenses", body, Ct);
        response.IsSuccessStatusCode.ShouldBeTrue(await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<IdBody>(Ct))!.ExpenseId;
    }

    private static Task<HttpResponseMessage> CorrectAsync(HttpClient client, Guid id, Dictionary<string, object> body)
        => client.PutAsJsonAsync($"/api/budget/expenses/{id}", body, Ct);

    private static async Task<ExpenseBody> GetAsync(HttpClient client, Guid id)
        => (await client.GetFromJsonAsync<ExpenseBody>($"/api/budget/expenses/{id}", Ct))!;

    private static async Task<ListBody> ListAsync(HttpClient client, string query)
        => (await client.GetFromJsonAsync<ListBody>($"/api/budget/expenses{query}", Ct))!;

    private static async Task<SummaryBody> SummaryAsync(HttpClient client)
        => (await client.GetFromJsonAsync<SummaryBody>("/api/budget/summary?month=2026-10&scope=shared", Ct))!;

    private async Task<(HttpClient Client, Guid Account)> HouseholdAsync()
    {
        var h = await _scenario.NewHouseholdAsync();
        return (h.Owner, await BudgetScenario.DefaultEnvelopeAsync(h.Owner));
    }

    /// <summary>A split expense comes back with its lines and main category, in the list and in history; any other has one line.</summary>
    [Fact]
    public async Task Create_Lines_AreReturnedEverywhere()
    {
        var (client, account) = await HouseholdAsync();
        var split = await CreateAsync(client, Body(account, lines: GroceriesAndHealth));
        var plain = await CreateAsync(client, Body(account, category: "Transport", occurredOn: "2026-10-02"));

        var expense = await GetAsync(client, split);
        var list = await ListAsync(client, "");

        LineBody[] expected = [new("Groceries", "70.00"), new("Health", "30.00")];
        expense.Category.ShouldBe("Groceries");
        expense.Lines.ShouldBe(expected);
        expense.History.Single().Snapshot.Lines.ShouldBe(expected);
        list.Items.Single(e => e.Id == split).Lines.ShouldBe(expected);
        list.Items.Single(e => e.Id == plain).Lines.ShouldBe([new("Transport", "100.00")]);
        (await GetAsync(client, plain)).History.Single().Snapshot.Lines.ShouldBe([new("Transport", "100.00")]);
    }

    /// <summary>A category and lines together, neither of them, or bad lines are a 400 that names the field.</summary>
    /// <param name="category">The category sent, if any.</param>
    /// <param name="lines">The lines sent, as JSON, if any.</param>
    /// <param name="field">The field the answer names.</param>
    [Theory]
    [InlineData(null, null, "Category")]
    [InlineData("Groceries", """[{"category":"Groceries","amount":"100.00"}]""", "Category")]
    [InlineData(null, "[]", "Lines")]
    [InlineData(null, "[null]", "Lines[0].Category")]
    [InlineData(null, """[{"category":"Nope","amount":"100.00"}]""", "Lines[0].Category")]
    [InlineData(null, """[{"category":"Groceries","amount":"70.00"},{"category":"groceries","amount":"30.00"}]""", "Lines[1].Category")]
    [InlineData(null, """[{"category":"Groceries","amount":"100.00"},{"category":"Health","amount":"0.00"}]""", "Lines[1].Amount")]
    public async Task Create_InvalidShape_IsA400(string? category, string? lines, string field)
    {
        var (client, account) = await HouseholdAsync();
        var body = Body(account, category: category);
        if (lines is not null)
            body["lines"] = JsonElement.Parse(lines);

        var response = await client.PostAsJsonAsync("/api/budget/expenses", body, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadFromJsonAsync<ProblemBody>(Ct))!.Errors!.Keys.ShouldContain(field);
    }

    /// <summary>Lines that do not add up are refused with their own code, and nothing is recorded.</summary>
    [Fact]
    public async Task Create_LinesNotAddingUp_IsRefused()
    {
        var (client, account) = await HouseholdAsync();

        var response = await client.PostAsJsonAsync("/api/budget/expenses", Body(account, amount: "100.01", lines: GroceriesAndHealth), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await response.Content.ReadFromJsonAsync<ProblemBody>(Ct))!.Code.ShouldBe("budget.lines_do_not_add_up");
        (await ListAsync(client, "")).TotalCount.ShouldBe(0);
    }

    /// <summary>The budget must have the category of every line, and a new line cannot use an archived one; a line that was there may stay.</summary>
    [Fact]
    public async Task Lines_UnknownOrArchivedCategory_AreRefused()
    {
        var (client, account) = await HouseholdAsync();
        var other = await HouseholdAsync();
        var foreign = (await (await other.Client.PostAsJsonAsync("/api/budget/categories", new { name = "Pets", icon = "paw-print", colour = "teal" }, Ct))
            .Content.ReadFromJsonAsync<CategoryBody>(Ct))!.Code;
        var split = await CreateAsync(client, Body(account, lines: GroceriesAndHealth));

        (await client.PostAsJsonAsync("/api/budget/expenses", Body(account, lines: [Line("Groceries", "70.00"), Line(foreign, "30.00")]), Ct))
            .StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await client.PostAsJsonAsync("/api/budget/categories/Health/archive", new { expectedRevision = 0 }, Ct)).EnsureSuccessStatusCode();
        (await client.PostAsJsonAsync("/api/budget/expenses", Body(account, lines: GroceriesAndHealth), Ct))
            .StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await CorrectAsync(client, split, Body(lines: [Line("Groceries", "60.00"), Line("Health", "40.00")], expected: 1)))
            .StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    /// <summary>A retry is recognised with the lines in any order; another amount under the same key is a conflict.</summary>
    [Fact]
    public async Task Create_Retry_IsRecognised()
    {
        var (client, account) = await HouseholdAsync();
        var key = Guid.NewGuid();
        var id = await CreateAsync(client, Body(account, lines: GroceriesAndHealth, merchant: "Lidl", requestId: key));

        (await CreateAsync(client, Body(account, lines: [Line("health", "30"), Line("Groceries", "70")], merchant: " Lidl ", requestId: key))).ShouldBe(id);

        (await client.PostAsJsonAsync("/api/budget/expenses", Body(account, lines: [Line("Groceries", "60"), Line("Health", "40")], merchant: "Lidl", requestId: key), Ct))
            .StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await client.PostAsJsonAsync("/api/budget/expenses", Body(account, lines: GroceriesAndHealth, requestId: key), Ct))
            .StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    /// <summary>A client that knows neither lines nor the merchant cannot erase them; one line undoes the split.</summary>
    [Fact]
    public async Task Correct_ByAnOlderClient_ErasesNothing()
    {
        var (client, account) = await HouseholdAsync();
        var split = await CreateAsync(client, Body(account, lines: GroceriesAndHealth, merchant: "Lidl"));
        var plain = await CreateAsync(client, Body(account, category: "Transport", merchant: "Shell"));

        var refused = await CorrectAsync(client, split, Body(amount: "90.00", category: "Groceries", expected: 1));
        var corrected = await CorrectAsync(client, plain, Body(amount: "90.00", category: "Transport", expected: 1));

        refused.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await refused.Content.ReadFromJsonAsync<ProblemBody>(Ct))!.Code.ShouldBe("budget.expense_is_split");
        corrected.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await GetAsync(client, split)).Lines.Count.ShouldBe(2);
        (await GetAsync(client, plain)).Merchant.ShouldBe("Shell");

        (await CorrectAsync(client, split, Body(lines: [Line("Health", "100.00")], merchant: "", expected: 1))).StatusCode.ShouldBe(HttpStatusCode.OK);
        var undone = await GetAsync(client, split);
        undone.Lines.ShouldBe([new("Health", "100.00")]);
        undone.Merchant.ShouldBeNull();
        undone.History.Select(r => (r.Snapshot.Lines.Count, r.Snapshot.Merchant)).ShouldBe([(2, "Lidl"), (1, null)]);
    }

    /// <summary>Replacing some lines, adding and removing others is stored; a retry of it adds no revision.</summary>
    [Fact]
    public async Task Correct_Lines_ReplacesThem()
    {
        var (client, account) = await HouseholdAsync();
        var id = await CreateAsync(client, Body(account, lines: GroceriesAndHealth));
        var body = Body(amount: "120.00", lines: [Line("Health", "80.00"), Line("Transport", "40.00")], expected: 1);

        (await CorrectAsync(client, id, body)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await CorrectAsync(client, id, body)).StatusCode.ShouldBe(HttpStatusCode.OK);

        var expense = await GetAsync(client, id);
        expense.Revision.ShouldBe(2);
        expense.Category.ShouldBe("Health");
        expense.Lines.ShouldBe([new("Health", "80.00"), new("Transport", "40.00")]);
    }

    /// <summary>The summary adds each line to its category and counts the expense once; the list agrees under a category filter.</summary>
    [Fact]
    public async Task Totals_SplitExpense_CountsOnceAndAddsEachLine()
    {
        var (client, account) = await HouseholdAsync();
        await CreateAsync(client, Body(account, lines: GroceriesAndHealth));
        await CreateAsync(client, Body(account, amount: "10.00", category: "Health"));
        var voided = await CreateAsync(client, Body(account, lines: GroceriesAndHealth));
        (await client.PostAsJsonAsync($"/api/budget/expenses/{voided}/void", new { clientRequestId = Guid.NewGuid(), expectedRevision = 1, reason = "double" }, Ct))
            .EnsureSuccessStatusCode();

        var summary = await SummaryAsync(client);
        var all = await ListAsync(client, "");
        var health = await ListAsync(client, "?category=Health");
        var both = await ListAsync(client, "?category=Health&category=Groceries");

        (summary.TotalSpent, summary.ExpenseCount).ShouldBe(("110.00", 2));
        summary.Envelopes.Single(e => e.AccountId == account).ShouldBe(new EnvelopeBody(account, "110.00", 2));
        summary.Categories.ShouldBe([new("Groceries", "70.00"), new("Health", "40.00")]);
        (all.TotalAmount, all.ActiveCount, all.YourShareAmount).ShouldBe(("110.00", 2, "0.00"));
        (health.TotalAmount, health.ActiveCount, health.YourShareAmount).ShouldBe(("40.00", 2, null));
        health.DailyTotals.ShouldBe([new("2026-10-01", "40.00", 2)]);
        (both.TotalAmount, both.ActiveCount).ShouldBe(("110.00", 2));
        (await ListAsync(client, "?category=Transport")).TotalCount.ShouldBe(0);
    }

    /// <summary>Another adult's private split expense shows in nobody else's list, counts, totals or summary, nor by its id.</summary>
    [Fact]
    public async Task HiddenSplitExpense_ShowsNowhere()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        var opened = await bea.Client.PostAsJsonAsync("/api/budget/accounts", new { name = "Mine", visibility = "Personal" }, Ct);
        var hidden = Body((await opened.Content.ReadFromJsonAsync<AccountBody>(Ct))!.Id, lines: GroceriesAndHealth, merchant: "Lidl");
        hidden.Remove("fundingSource");
        var id = await CreateAsync(bea.Client, hidden);

        (await ListAsync(bea.Client, "?category=Health")).TotalAmount.ShouldBe("30.00");
        foreach (var query in new[] { "", "?category=Health", "?category=Health&category=Groceries" })
        {
            var list = await ListAsync(h.Owner, query);
            (list.TotalCount, list.ActiveCount, list.TotalAmount, list.DailyTotals.Count).ShouldBe((0, 0, "0.00", 0));
        }

        foreach (var scope in new[] { "shared", "personal" })
        {
            var summary = (await h.Owner.GetFromJsonAsync<SummaryBody>($"/api/budget/summary?month=2026-10&scope={scope}", Ct))!;
            (summary.TotalSpent, summary.ExpenseCount, summary.Categories.Count).ShouldBe(("0.00", 0, 0));
        }

        (await h.Owner.GetAsync($"/api/budget/expenses/{id}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>The duplicate hint finds a split expense by its whole amount and any one of its categories.</summary>
    [Fact]
    public async Task DuplicateHint_OneCategoryInCommon_Matches()
    {
        var (client, account) = await HouseholdAsync();
        var id = await CreateAsync(client, Body(account, lines: GroceriesAndHealth));

        (await ListAsync(client, "?amount=100.00&category=Transport&category=Health&from=2026-09-29&to=2026-10-03")).Items.Single().Id.ShouldBe(id);
        (await ListAsync(client, "?amount=30.00&category=Health")).TotalCount.ShouldBe(0);
        (await client.GetAsync("/api/budget/expenses?category=Health&category=Nope", Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <summary>Settling up uses the whole amount, split or not.</summary>
    [Fact]
    public async Task Settlement_SplitExpense_IsTheSame()
    {
        async Task<string> SettledAsync(string? category, object[]? lines)
        {
            var h = await _scenario.NewHouseholdAsync();
            var bea = await _scenario.MemberAsync(h, "Adult");
            var body = Body(await BudgetScenario.DefaultEnvelopeAsync(h.Owner), category: category, lines: lines);
            body["fundingSource"] = "Individual";
            body["paidByPersonId"] = h.OwnerPersonId;
            body["participantIds"] = new[] { h.OwnerPersonId, bea.PersonId };
            await CreateAsync(h.Owner, body);
            return (await h.Owner.GetStringAsync("/api/budget/settlement", Ct)).Replace($"{h.OwnerPersonId}", "owner").Replace($"{bea.PersonId}", "bea");
        }

        var split = await SettledAsync(null, GroceriesAndHealth);

        split.ShouldContain("50.00");
        split.ShouldBe(await SettledAsync("Groceries", null));
    }

    /// <summary>
    /// The version before knows no lines: it moves the revision on and leaves them. They then count nowhere, and the
    /// next correction here removes them.
    /// </summary>
    [Fact]
    public async Task LinesOfAnotherRevision_AreIgnored()
    {
        var (client, account) = await HouseholdAsync();
        var id = await CreateAsync(client, Body(account, lines: GroceriesAndHealth));
        await using var db = new BudgetDbContext(new DbContextOptionsBuilder<BudgetDbContext>().UseNpgsql(_databases.BudgetConnectionString).Options);
        (await db.Database.ExecuteSqlAsync($"UPDATE expenses SET category = 'Transport', amount = 90, revision = 2 WHERE id = {id}", Ct)).ShouldBe(1);

        (await GetAsync(client, id)).Lines.ShouldBe([new("Transport", "90.00")]);
        (await SummaryAsync(client)).Categories.ShouldBe([new("Transport", "90.00")]);
        (await ListAsync(client, "?category=Health")).TotalCount.ShouldBe(0);
        (await ListAsync(client, "?category=Transport")).TotalAmount.ShouldBe("90.00");

        // A correction of it may name one category again: the expense is not split any more.
        await db.Database.ExecuteSqlAsync($"UPDATE expense_revisions SET revision_number = 2 WHERE expense_id = {id}", Ct);
        (await CorrectAsync(client, id, Body(amount: "80.00", category: "Transport", expected: 2))).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM expense_category_lines WHERE expense_id = {id}""").SingleAsync(Ct)).ShouldBe(0);
    }

    /// <summary>A merchant that is too long is a 400.</summary>
    [Fact]
    public async Task Merchant_TooLong_IsA400()
    {
        var (client, account) = await HouseholdAsync();
        var id = await CreateAsync(client, Body(account, category: "Groceries"));

        (await client.PostAsJsonAsync("/api/budget/expenses", Body(account, category: "Groceries", merchant: new string('a', 81)), Ct))
            .StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await CorrectAsync(client, id, Body(category: "Groceries", merchant: new string('a', 81), expected: 1))).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await GetAsync(client, id)).Merchant.ShouldBeNull();
    }

    private sealed record IdBody(Guid ExpenseId);
    private sealed record CategoryBody(string Code);
    private sealed record ProblemBody(string? Code, Dictionary<string, string[]>? Errors);
    private sealed record LineBody(string Category, string Amount);
    private sealed record SnapshotBody(List<LineBody> Lines, string? Merchant);
    private sealed record RevisionBody(SnapshotBody Snapshot);
    private sealed record ExpenseBody(Guid Id, int Revision, string Category, string? Merchant, List<LineBody> Lines, List<RevisionBody> History);
    private sealed record DayBody(string Date, string Total, int Count);
    private sealed record AccountBody(Guid Id);
    private sealed record ListBody(List<ExpenseBody> Items, int TotalCount, int ActiveCount, string TotalAmount, string? YourShareAmount, List<DayBody> DailyTotals);
    private sealed record EnvelopeBody(Guid AccountId, string Spent, int ExpenseCount);
    private sealed record CategoryTotalBody(string Category, string Spent);
    private sealed record SummaryBody(string TotalSpent, int ExpenseCount, List<EnvelopeBody> Envelopes, List<CategoryTotalBody> Categories);
}
