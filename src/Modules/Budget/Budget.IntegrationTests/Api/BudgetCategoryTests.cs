namespace Budget.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Budget.IntegrationTests.Infrastructure;

/// <summary>#1434 — categories per budget: who may change them, which names are free, and what archiving does.</summary>
public sealed class BudgetCategoryTests : IClassFixture<BudgetDatabaseFixture>
{
    private const string Url = "/api/budget/categories";

    private readonly BudgetScenario _scenario;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public BudgetCategoryTests(BudgetDatabaseFixture fixture)
    {
        _scenario = new BudgetScenario(fixture.Factory);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<List<CategoryBody>> ListAsync(HttpClient client)
        => (await client.GetFromJsonAsync<List<CategoryBody>>(Url, Ct))!;

    private static Task<HttpResponseMessage> AddRawAsync(HttpClient client, string name)
        => client.PostAsJsonAsync(Url, new { name, icon = "paw-print", colour = "teal" }, Ct);

    private static async Task<CategoryBody> AddAsync(HttpClient client, string name)
        => await BodyAsync(await AddRawAsync(client, name), HttpStatusCode.Created);

    private static Task<HttpResponseMessage> RenameRawAsync(HttpClient client, string code, string? name, int expectedRevision)
        => client.PutAsJsonAsync($"{Url}/{code}", new { name, icon = "gift", colour = "pink", expectedRevision }, Ct);

    private static Task<HttpResponseMessage> PostRevisionAsync(HttpClient client, string code, string action, int expectedRevision)
        => client.PostAsJsonAsync($"{Url}/{code}/{action}", new { expectedRevision }, Ct);

    private static async Task<CategoryBody> BodyAsync(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
    {
        response.StatusCode.ShouldBe(expected, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<CategoryBody>(Ct))!;
    }

    private static async Task ShouldFailAsync(HttpResponseMessage response, HttpStatusCode expected, string? code = null)
    {
        response.StatusCode.ShouldBe(expected, await response.Content.ReadAsStringAsync(Ct));
        if (code is not null)
            (await response.Content.ReadFromJsonAsync<ProblemBody>(Ct))!.Code.ShouldBe(code);
    }

    private static Task<HttpResponseMessage> SpendAsync(HttpClient client, Guid accountId, string category, Guid? requestId = null)
        => client.PostAsJsonAsync("/api/budget/expenses", new
        {
            clientRequestId = requestId ?? Guid.NewGuid(),
            accountId,
            amount = "10.00",
            occurredOn = "2026-10-01",
            category,
            fundingSource = "HouseholdFunds",
        }, Ct);

    private static Task<HttpResponseMessage> CorrectAsync(HttpClient client, Guid expenseId, int expectedRevision, string category, string amount, Guid? requestId = null)
        => client.PutAsJsonAsync($"/api/budget/expenses/{expenseId}", new
        {
            clientRequestId = requestId ?? Guid.NewGuid(),
            expectedRevision,
            reason = "fix",
            amount,
            occurredOn = "2026-10-01",
            category,
            fundingSource = "HouseholdFunds",
        }, Ct);

    /// <summary>A new budget has the built-in categories without any stored row.</summary>
    [Fact]
    public async Task List_NewBudget_ReturnsBuiltInCategories()
    {
        var h = await _scenario.NewHouseholdAsync();

        var categories = await ListAsync(h.Owner);

        categories.Select(c => c.Code).ShouldBe(["Groceries", "Housing", "Utilities", "Transport", "Health", "Leisure", "Education", "Other"]);
        categories.ShouldAllBe(c => c.Name == null && c.Revision == 0 && !c.IsArchived);
    }

    /// <summary>An added category works like a built-in one in an expense, its history, the list filter and the summary.</summary>
    [Fact]
    public async Task Create_ThenSpend_IsUsedEverywhere()
    {
        var h = await _scenario.NewHouseholdAsync();
        var envelope = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);

        var pets = await AddAsync(h.Owner, "  Pets ");
        pets.ShouldBe(new CategoryBody(pets.Code, "Pets", "paw-print", "teal", false, 1));
        (await ListAsync(h.Owner))[^1].ShouldBe(pets);

        var response = await SpendAsync(h.Owner, envelope, pets.Code.ToUpperInvariant());
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
        var id = (await response.Content.ReadFromJsonAsync<ExpenseIdBody>(Ct))!.ExpenseId;
        (await SpendAsync(h.Owner, envelope, "Other")).StatusCode.ShouldBe(HttpStatusCode.Created);

        var expense = (await h.Owner.GetFromJsonAsync<ExpenseBody>($"/api/budget/expenses/{id}", Ct))!;
        expense.Category.ShouldBe(pets.Code);
        expense.History.ShouldHaveSingleItem().Snapshot.Category.ShouldBe(pets.Code);
        (await h.Owner.GetFromJsonAsync<ListBody>($"/api/budget/expenses?category={pets.Code}", Ct))!.Items.ShouldHaveSingleItem().Id.ShouldBe(id);
        (await h.Owner.GetFromJsonAsync<SummaryBody>("/api/budget/summary?month=2026-10&scope=shared", Ct))!
            .Categories.Select(c => c.Category).ShouldBe([pets.Code, "Other"], ignoreOrder: true);
    }

    /// <summary>A built-in category takes a new name, and an empty one brings the translated name back.</summary>
    [Fact]
    public async Task Update_BuiltIn_StoresAndClearsName()
    {
        var h = await _scenario.NewHouseholdAsync();

        (await BodyAsync(await RenameRawAsync(h.Owner, "Other", "Misc", 0))).ShouldBe(new CategoryBody("Other", "Misc", "gift", "pink", false, 1));
        await ShouldFailAsync(await RenameRawAsync(h.Owner, "Other", "Again", 0), HttpStatusCode.Conflict);
        (await BodyAsync(await RenameRawAsync(h.Owner, "Other", "", 1))).Name.ShouldBeNull();
        (await ListAsync(h.Owner)).Count.ShouldBe(8);
    }

    /// <summary>A name is taken by another active category in any case, and by a built-in one in both languages.</summary>
    [Theory]
    [InlineData(" PETS ")]
    [InlineData("groceries")]
    [InlineData("ZAKUPY SPOŻYWCZE")]
    [InlineData("Zakupy spoz\u0307ywcze")] // the same letter as z and a combining dot
    public async Task CreateOrRename_NameInUse_IsRejected(string name)
    {
        var h = await _scenario.NewHouseholdAsync();
        await AddAsync(h.Owner, "Pets");
        var cars = await AddAsync(h.Owner, "Cars");

        await ShouldFailAsync(await AddRawAsync(h.Owner, name), HttpStatusCode.UnprocessableEntity, "budget.duplicate_category_name");
        await ShouldFailAsync(await RenameRawAsync(h.Owner, cars.Code, name, 1), HttpStatusCode.UnprocessableEntity, "budget.duplicate_category_name");
    }

    /// <summary>A rename or an archive frees the name; taking it blocks the way back.</summary>
    [Fact]
    public async Task RestoreOrClearName_NameTakenMeanwhile_IsRejected()
    {
        var h = await _scenario.NewHouseholdAsync();
        await BodyAsync(await RenameRawAsync(h.Owner, "Health", "Doctors", 0));
        await AddAsync(h.Owner, "Zdrowie");
        await ShouldFailAsync(await RenameRawAsync(h.Owner, "Health", null, 1), HttpStatusCode.UnprocessableEntity, "budget.duplicate_category_name");

        var pets = await AddAsync(h.Owner, "Pets");
        await BodyAsync(await PostRevisionAsync(h.Owner, pets.Code, "archive", 1));
        var second = await AddAsync(h.Owner, "pets");
        await ShouldFailAsync(await PostRevisionAsync(h.Owner, pets.Code, "restore", 2), HttpStatusCode.UnprocessableEntity, "budget.duplicate_category_name");
        await BodyAsync(await RenameRawAsync(h.Owner, second.Code, "Dogs", 1));
        (await BodyAsync(await PostRevisionAsync(h.Owner, pets.Code, "restore", 2))).IsArchived.ShouldBeFalse();
    }

    /// <summary>Requests at the same time cannot store one name twice, nor the row of one built-in category twice.</summary>
    [Fact]
    public async Task Change_Concurrently_OneWins()
    {
        var h = await _scenario.NewHouseholdAsync();

        var added = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => AddRawAsync(h.Owner, "Pets")));
        added.Select(r => r.StatusCode).Order().ShouldBe([HttpStatusCode.Created, .. Enumerable.Repeat(HttpStatusCode.UnprocessableEntity, 4)]);

        var archived = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => PostRevisionAsync(h.Owner, "Leisure", "archive", 0)));
        archived.Select(r => r.StatusCode).Order().ShouldBe([HttpStatusCode.OK, .. Enumerable.Repeat(HttpStatusCode.Conflict, 4)]);
    }

    /// <summary>
    /// An archived category stays on its expense, also through a correction, and is refused for a new choice.
    /// A retry of a request sent before the archive still returns the original.
    /// </summary>
    [Fact]
    public async Task Archive_UsedCategory_StaysOnOldExpensesOnly()
    {
        var h = await _scenario.NewHouseholdAsync();
        var envelope = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var pets = await AddAsync(h.Owner, "Pets");
        var requestId = Guid.NewGuid();
        var id = (await (await SpendAsync(h.Owner, envelope, pets.Code, requestId)).Content.ReadFromJsonAsync<ExpenseIdBody>(Ct))!.ExpenseId;
        var other = (await (await SpendAsync(h.Owner, envelope, "Other")).Content.ReadFromJsonAsync<ExpenseIdBody>(Ct))!.ExpenseId;
        await BodyAsync(await PostRevisionAsync(h.Owner, pets.Code, "archive", 1));

        await ShouldFailAsync(await SpendAsync(h.Owner, envelope, pets.Code), HttpStatusCode.UnprocessableEntity, "budget.category_archived");
        await ShouldFailAsync(await CorrectAsync(h.Owner, other, 1, pets.Code, "10.00"), HttpStatusCode.UnprocessableEntity, "budget.category_archived");

        (await SpendAsync(h.Owner, envelope, pets.Code, requestId)).StatusCode.ShouldBe(HttpStatusCode.OK);
        var corrected = await CorrectAsync(h.Owner, id, 1, pets.Code, "12.00");
        corrected.StatusCode.ShouldBe(HttpStatusCode.OK, await corrected.Content.ReadAsStringAsync(Ct));
        (await h.Owner.GetFromJsonAsync<ExpenseBody>($"/api/budget/expenses/{id}", Ct))!.Category.ShouldBe(pets.Code);
    }

    /// <summary>A retry of a correction sent before the archive returns its original result, although another correction followed.</summary>
    [Fact]
    public async Task Correct_RetryAfterArchive_ReturnsTheOriginal()
    {
        var h = await _scenario.NewHouseholdAsync();
        var envelope = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var id = (await (await SpendAsync(h.Owner, envelope, "Other")).Content.ReadFromJsonAsync<ExpenseIdBody>(Ct))!.ExpenseId;
        var requestId = Guid.NewGuid();
        (await CorrectAsync(h.Owner, id, 1, "Leisure", "10.00", requestId)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await CorrectAsync(h.Owner, id, 2, "Health", "10.00")).StatusCode.ShouldBe(HttpStatusCode.OK);
        await BodyAsync(await PostRevisionAsync(h.Owner, "Leisure", "archive", 0));

        var retry = await CorrectAsync(h.Owner, id, 1, "Leisure", "10.00", requestId);

        retry.StatusCode.ShouldBe(HttpStatusCode.OK, await retry.Content.ReadAsStringAsync(Ct));
        (await h.Owner.GetFromJsonAsync<ExpenseBody>($"/api/budget/expenses/{id}", Ct))!.Category.ShouldBe("Health");
    }

    /// <summary>A retry of an import sent before the archive returns the original expenses.</summary>
    [Fact]
    public async Task Import_RetryAfterArchive_ReturnsTheOriginal()
    {
        var h = await _scenario.NewHouseholdAsync();
        var body = new
        {
            clientRequestId = Guid.NewGuid(),
            accountId = await BudgetScenario.DefaultEnvelopeAsync(h.Owner),
            rows = new[] { new { sourceKey = new string('c', 64), amount = "1.00", occurredOn = "2026-10-01", category = "Leisure", fundingSource = "HouseholdFunds" } },
        };
        (await h.Owner.PostAsJsonAsync("/api/budget/imports", body, Ct)).StatusCode.ShouldBe(HttpStatusCode.Created);
        await BodyAsync(await PostRevisionAsync(h.Owner, "Leisure", "archive", 0));

        (await h.Owner.PostAsJsonAsync("/api/budget/imports", body, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    /// <summary>An imported row cannot use an archived category, and the error names the row and the reason.</summary>
    [Fact]
    public async Task Import_ArchivedCategory_IsRejectedWithRow()
    {
        var h = await _scenario.NewHouseholdAsync();
        var envelope = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        await BodyAsync(await PostRevisionAsync(h.Owner, "Leisure", "archive", 0));

        var response = await h.Owner.PostAsJsonAsync("/api/budget/imports", new
        {
            clientRequestId = Guid.NewGuid(),
            accountId = envelope,
            rows = new[]
            {
                new { sourceKey = new string('a', 64), amount = "1.00", occurredOn = "2026-10-01", category = "Other", fundingSource = "HouseholdFunds" },
                new { sourceKey = new string('b', 64), amount = "2.00", occurredOn = "2026-10-01", category = "Leisure", fundingSource = "HouseholdFunds" },
            },
        }, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        var problem = (await response.Content.ReadFromJsonAsync<ProblemBody>(Ct))!;
        problem.Code.ShouldBe("budget.category_archived");
        problem.Detail.ShouldNotBeNull().ShouldStartWith("Rows[1]");
    }

    /// <summary>Other cannot be archived, a code nobody has is not found, and a wrong shape is a 400.</summary>
    [Fact]
    public async Task Change_NotPossible_IsRejected()
    {
        var h = await _scenario.NewHouseholdAsync();

        await ShouldFailAsync(await PostRevisionAsync(h.Owner, "Other", "archive", 0), HttpStatusCode.UnprocessableEntity);
        await ShouldFailAsync(await PostRevisionAsync(h.Owner, "Nothing", "archive", 0), HttpStatusCode.NotFound);
        await ShouldFailAsync(await PostRevisionAsync(h.Owner, new string('a', 32), "archive", 1), HttpStatusCode.NotFound);
        await ShouldFailAsync(await AddRawAsync(h.Owner, new string('x', 41)), HttpStatusCode.BadRequest);
        await ShouldFailAsync(
            await h.Owner.PostAsJsonAsync(Url, new { name = "Pets", icon = "rocket", colour = "teal" }, Ct), HttpStatusCode.BadRequest);
    }

    /// <summary>A budget takes 100 categories of its own; archived ones count.</summary>
    [Fact]
    public async Task Create_OverTheLimit_IsRejected()
    {
        var h = await _scenario.NewHouseholdAsync();
        var first = await AddAsync(h.Owner, "Own 0");
        await BodyAsync(await PostRevisionAsync(h.Owner, first.Code, "archive", 1));
        for (var i = 1; i < 100; i++)
            await AddAsync(h.Owner, $"Own {i}");

        await ShouldFailAsync(await AddRawAsync(h.Owner, "One more"), HttpStatusCode.UnprocessableEntity, "budget.too_many_categories");
    }

    /// <summary>A child sees the categories but changes none; a guest sees none.</summary>
    [Fact]
    public async Task ChildAndGuest_CannotChangeCategories()
    {
        var h = await _scenario.NewHouseholdAsync();
        var child = (await _scenario.MemberAsync(h, "Child")).Client;
        var guest = (await _scenario.MemberAsync(h, "Guest")).Client;
        var pets = await AddAsync(h.Owner, "Pets");

        (await ListAsync(child)).ShouldContain(pets);
        foreach (var client in new[] { child, guest })
        {
            await ShouldFailAsync(await AddRawAsync(client, "Toys"), HttpStatusCode.Forbidden);
            await ShouldFailAsync(await RenameRawAsync(client, pets.Code, "Toys", 1), HttpStatusCode.Forbidden);
            await ShouldFailAsync(await PostRevisionAsync(client, pets.Code, "archive", 1), HttpStatusCode.Forbidden);
            await ShouldFailAsync(await PostRevisionAsync(client, pets.Code, "restore", 1), HttpStatusCode.Forbidden);
        }

        (await guest.GetAsync(Url, Ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    /// <summary>Another household neither sees, changes nor uses the category, and learns nothing from the error.</summary>
    [Fact]
    public async Task OtherHousehold_NeverReachesTheCategory()
    {
        var a = await _scenario.NewHouseholdAsync();
        var b = await _scenario.NewHouseholdAsync();
        var pets = await AddAsync(a.Owner, "Pets");
        var envelope = await BudgetScenario.DefaultEnvelopeAsync(b.Owner);

        (await ListAsync(b.Owner)).ShouldNotContain(c => c.Code == pets.Code);
        await ShouldFailAsync(await RenameRawAsync(b.Owner, pets.Code, "Mine", 1), HttpStatusCode.NotFound);
        await ShouldFailAsync(await PostRevisionAsync(b.Owner, pets.Code, "archive", 1), HttpStatusCode.NotFound);

        var foreign = await SpendAsync(b.Owner, envelope, pets.Code);
        var unknown = await SpendAsync(b.Owner, envelope, new string('a', 32));
        foreign.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        unknown.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await foreign.Content.ReadFromJsonAsync<ProblemBody>(Ct)).ShouldBe(await unknown.Content.ReadFromJsonAsync<ProblemBody>(Ct));

        // The same name is free in another budget.
        await AddAsync(b.Owner, "Pets");
    }

    private sealed record CategoryBody(string Code, string? Name, string Icon, string Colour, bool IsArchived, int Revision);
    private sealed record ProblemBody(string? Code, string? Detail);
    private sealed record ExpenseIdBody(Guid ExpenseId);
    private sealed record ExpenseBody(Guid Id, string Category, List<RevisionBody>? History);
    private sealed record RevisionBody(SnapshotBody Snapshot);
    private sealed record SnapshotBody(string Category);
    private sealed record ListBody(List<ExpenseBody> Items);
    private sealed record SummaryBody(List<SummaryCategoryBody> Categories);
    private sealed record SummaryCategoryBody(string Category);
}
