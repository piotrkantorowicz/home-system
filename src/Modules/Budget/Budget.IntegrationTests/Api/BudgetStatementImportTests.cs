namespace Budget.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using System.Text;
using Budget.IntegrationTests.Infrastructure;

/// <summary>#672 — importing previewed rows: all or none, replay, overlap and the import as revision source.</summary>
public sealed class BudgetStatementImportTests : IClassFixture<BudgetDatabaseFixture>
{
    private static readonly byte[] Mbank = File.ReadAllBytes(Path.Join(AppContext.BaseDirectory, "Fixtures", "mbank.csv"));

    private static readonly byte[] Revolut = Encoding.UTF8.GetBytes("""
        Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance
        CARD_PAYMENT,Current,2026-10-19 12:00:00,2026-10-20 08:00:00,Shop,-12.50,0.00,PLN,COMPLETED,900.00
        ATM,Current,2026-10-19 13:00:00,2026-10-20 08:00:00,Cash at Shop,-200.00,0.00,PLN,COMPLETED,700.00
        CARD_PAYMENT,Current,2026-10-19 14:00:00,2026-10-20 08:00:00,Cafe Paris,-4.20,0.00,EUR,COMPLETED,95.80
        EXCHANGE,Current,2026-10-19 15:00:00,2026-10-19 15:00:00,Exchanged to EUR,-430.00,0.00,PLN,COMPLETED,270.00
        EXCHANGE,Current,2026-10-19 15:00:00,2026-10-19 15:00:00,Exchanged to EUR,100.00,0.00,EUR,COMPLETED,100.00
        TOPUP,Current,2026-10-19 16:00:00,2026-10-19 16:00:00,Top-up,500.00,0.00,PLN,COMPLETED,770.00
        """);

    private readonly BudgetApiFactory _factory;
    private readonly BudgetScenario _scenario;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public BudgetStatementImportTests(BudgetDatabaseFixture fixture)
    {
        _factory = fixture.Factory;
        _scenario = new BudgetScenario(_factory);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<List<CandidateBody>> PreviewAsync(HttpClient client, Guid accountId, byte[]? statement = null)
        => (await PreviewFileAsync(client, accountId, statement ?? Mbank)).Candidates;

    private static async Task<PreviewBody> PreviewFileAsync(HttpClient client, Guid accountId, byte[] statement)
    {
        using var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(statement), "file", "statement.csv");
        form.Add(new StringContent(accountId.ToString()), "budgetAccountId");
        var response = await client.PostAsync("/api/budget/imports/preview", form, Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<PreviewBody>(Ct))!;
    }

    private static object Row(CandidateBody c, string? funding = "HouseholdFunds", Guid[]? participants = null, Guid? payer = null)
        => new
        {
            c.SourceKey,
            c.Amount,
            c.OccurredOn,
            category = "Other",
            fundingSource = funding,
            paidByPersonId = payer,
            participantIds = participants,
            c.Description,
        };

    private static Task<HttpResponseMessage> ImportAsync(HttpClient client, Guid requestId, Guid accountId, params object[] rows)
        => client.PostAsJsonAsync("/api/budget/imports", new { clientRequestId = requestId, accountId, rows }, Ct);

    private static async Task<int> CountAsync(HttpClient client)
        => (await client.GetFromJsonAsync<PageBody>("/api/budget/expenses?includeVoided=true", Ct))!.TotalCount;

    /// <summary>Every row becomes an expense whose first revision is the import; the same statement then previews as already imported.</summary>
    [Fact]
    public async Task Import_PreviewedRows_CreatesExpensesFromTheImport()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var candidates = await PreviewAsync(h.Owner, account);

        var response = await ImportAsync(h.Owner, Guid.NewGuid(), account, [.. candidates.Select(c => Row(c))]);

        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
        var result = (await response.Content.ReadFromJsonAsync<ResultBody>(Ct))!;
        result.ExpenseIds.Count.ShouldBe(3);
        var first = (await h.Owner.GetFromJsonAsync<ExpenseBody>($"/api/budget/expenses/{result.ExpenseIds[0]}", Ct))!;
        (first.Amount, first.OccurredOn, first.Description).ShouldBe(("438.02", new DateOnly(2026, 10, 18), "APTEKA TESTOWA /BIALYSTOK"));
        first.History.ShouldHaveSingleItem().Operation.ShouldBe("Import");
        (await PreviewAsync(h.Owner, account)).Select(c => c.Status).ShouldBe(["AlreadyImported", "AlreadyImported", "AlreadyImported"]);
    }

    /// <summary>The merchant of the bank's row is kept on the expense; a cash withdrawal has none, and one that is too long is refused.</summary>
    [Fact]
    public async Task Import_Merchant_IsKeptOnTheExpense()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var candidates = await PreviewAsync(h.Owner, account, Revolut);
        var shop = candidates.Single(c => c.Description == "Shop");
        object Sent(string? merchant) => new { shop.SourceKey, shop.Amount, shop.OccurredOn, category = "Other", fundingSource = "HouseholdFunds", merchant };

        var refused = await ImportAsync(h.Owner, Guid.NewGuid(), account, Sent(new string('a', 81)));
        var result = (await (await ImportAsync(h.Owner, Guid.NewGuid(), account, Sent(shop.Merchant))).Content.ReadFromJsonAsync<ResultBody>(Ct))!;

        candidates.Single(c => c.Description.StartsWith("Cash", StringComparison.Ordinal)).Merchant.ShouldBeNull();
        refused.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await refused.Content.ReadAsStringAsync(Ct)).ShouldContain("Rows[0].Merchant");
        (await h.Owner.GetStringAsync($"/api/budget/expenses/{result.ExpenseIds.Single()}", Ct)).ShouldContain("\"merchant\":\"Shop\"");
    }

    /// <summary>A retry returns the original expenses and creates nothing; the same ID with other rows is a conflict.</summary>
    [Fact]
    public async Task Import_SameRequestAgain_ReplaysOrConflicts()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var candidates = await PreviewAsync(h.Owner, account);
        var requestId = Guid.NewGuid();
        var created = (await (await ImportAsync(h.Owner, requestId, account, Row(candidates[0]), Row(candidates[1])))
            .Content.ReadFromJsonAsync<ResultBody>(Ct))!;

        var replay = await ImportAsync(h.Owner, requestId, account, Row(candidates[0]), Row(candidates[1]));
        replay.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await replay.Content.ReadFromJsonAsync<ResultBody>(Ct))!.ExpenseIds.ShouldBe(created.ExpenseIds);

        (await ImportAsync(h.Owner, requestId, account, Row(candidates[0]), Row(candidates[2]))).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await ImportAsync(h.Owner, requestId, account, Row(candidates[0], funding: "Individual", participants: [h.OwnerPersonId], payer: h.OwnerPersonId), Row(candidates[1])))
            .StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await CountAsync(h.Owner)).ShouldBe(2);
    }

    /// <summary>One row the household rules reject fails the whole import, naming its 0-based index like shape errors, and nothing is written.</summary>
    [Fact]
    public async Task Import_OneInvalidRow_WritesNothing()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var candidates = await PreviewAsync(h.Owner, account);

        var response = await ImportAsync(h.Owner, Guid.NewGuid(), account,
            Row(candidates[0]), Row(candidates[1], funding: "Individual", participants: [Guid.NewGuid()], payer: h.OwnerPersonId));

        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("Rows[1]: Participants must be current owners or adults.");
        (await CountAsync(h.Owner)).ShouldBe(0);
        (await ImportAsync(h.Owner, Guid.NewGuid(), account, Row(candidates[0]), Row(candidates[0]))).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await ImportAsync(h.Owner, Guid.NewGuid(), account, Row(candidates[0] with { SourceKey = "not-a-key" }))).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <summary>A row imported by another request since the preview fails the whole later import, so a re-preview is needed.</summary>
    [Fact]
    public async Task Import_RowImportedSincePreview_ConflictsAndWritesNothing()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var candidates = await PreviewAsync(h.Owner, account);
        (await ImportAsync(bea.Client, Guid.NewGuid(), account, Row(candidates[0]))).StatusCode.ShouldBe(HttpStatusCode.Created);

        var late = await ImportAsync(h.Owner, Guid.NewGuid(), account, Row(candidates[0]), Row(candidates[1]));

        late.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await late.Content.ReadAsStringAsync(Ct)).ShouldContain("Preview the statement again");
        (await CountAsync(h.Owner)).ShouldBe(1);
    }

    /// <summary>Two concurrent imports of the same row with different request IDs: one wins, the other is a 409, never a 500.</summary>
    [Fact]
    public async Task Import_ConcurrentOverlappingImports_OneWinsOneConflicts()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var candidates = await PreviewAsync(h.Owner, account);

        var responses = await Task.WhenAll(
            ImportAsync(h.Owner, Guid.NewGuid(), account, Row(candidates[0]), Row(candidates[1])),
            ImportAsync(bea.Client, Guid.NewGuid(), account, Row(candidates[1]), Row(candidates[2])));

        responses.Select(r => r.StatusCode).Order().ShouldBe([HttpStatusCode.Created, HttpStatusCode.Conflict]);
        (await CountAsync(h.Owner)).ShouldBe(2);
    }

    /// <summary>A retry carrying only some of the original rows returns their expenses and writes nothing (§6).</summary>
    [Fact]
    public async Task Import_SubsetRetry_ReplaysThoseRows()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var candidates = await PreviewAsync(h.Owner, account);
        var requestId = Guid.NewGuid();
        var created = (await (await ImportAsync(h.Owner, requestId, account, Row(candidates[0]), Row(candidates[1])))
            .Content.ReadFromJsonAsync<ResultBody>(Ct))!;

        var replay = await ImportAsync(h.Owner, requestId, account, Row(candidates[1]));

        replay.StatusCode.ShouldBe(HttpStatusCode.OK);
        var result = (await replay.Content.ReadFromJsonAsync<ResultBody>(Ct))!;
        result.ExpenseIds.ShouldBe([created.ExpenseIds[1]]);
        result.Created.ShouldBeFalse();
        (await CountAsync(h.Owner)).ShouldBe(2);
    }

    /// <summary>An archived envelope is an envelope error, not one about the first row; more than 1000 rows is a 400.</summary>
    [Fact]
    public async Task Import_ArchivedEnvelopeOrTooManyRows_IsRejected()
    {
        var h = await _scenario.NewHouseholdAsync();
        var created = (await (await h.Owner.PostAsJsonAsync("/api/budget/accounts", new { name = "Old", visibility = "Household" }, Ct))
            .Content.ReadFromJsonAsync<RevisionedAccountBody>(Ct))!;
        var candidates = await PreviewAsync(h.Owner, created.Id);
        (await h.Owner.PostAsJsonAsync($"/api/budget/accounts/{created.Id}/archive", new { expectedRevision = created.Revision }, Ct)).EnsureSuccessStatusCode();

        var archived = await ImportAsync(h.Owner, Guid.NewGuid(), created.Id, Row(candidates[0]));
        archived.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        var body = await archived.Content.ReadAsStringAsync(Ct);
        body.ShouldContain("This envelope is archived");
        body.ShouldNotContain("Rows[");

        var tooMany = Enumerable.Range(0, 1001).Select(i => Row(candidates[0] with { SourceKey = i.ToString("x64", System.Globalization.CultureInfo.InvariantCulture) })).ToArray();
        (await ImportAsync(h.Owner, Guid.NewGuid(), created.Id, tooMany)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <summary>A personal envelope is paid by its owner without a payer in the request; a guest cannot import at all.</summary>
    [Fact]
    public async Task Import_PersonalEnvelopeOrGuest_FollowsExpenseAccess()
    {
        var h = await _scenario.NewHouseholdAsync();
        var guest = await _scenario.MemberAsync(h, "Guest");
        var personal = (await (await h.Owner.PostAsJsonAsync("/api/budget/accounts", new { name = "Mine", visibility = "Personal" }, Ct))
            .Content.ReadFromJsonAsync<AccountBody>(Ct))!.Id;
        var candidates = await PreviewAsync(h.Owner, personal);

        (await ImportAsync(h.Owner, Guid.NewGuid(), personal, Row(candidates[0], funding: null))).StatusCode.ShouldBe(HttpStatusCode.Created);
        (await ImportAsync(guest.Client, Guid.NewGuid(), personal, Row(candidates[1], funding: null))).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    /// <summary>Voiding an imported expense frees its row: it previews as new, imports again, and is then already imported.</summary>
    [Fact]
    public async Task Import_VoidedRow_CanBeImportedAgain()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var candidates = await PreviewAsync(h.Owner, account);
        var created = (await (await ImportAsync(h.Owner, Guid.NewGuid(), account, Row(candidates[0])))
            .Content.ReadFromJsonAsync<ResultBody>(Ct))!;
        (await h.Owner.PostAsJsonAsync($"/api/budget/expenses/{created.ExpenseIds[0]}/void",
            new { clientRequestId = Guid.NewGuid(), expectedRevision = 1, reason = "wrong envelope" }, Ct)).EnsureSuccessStatusCode();

        (await PreviewAsync(h.Owner, account))[0].Status.ShouldBe("VoidedEarlier");
        var again = await ImportAsync(h.Owner, Guid.NewGuid(), account, Row(candidates[0]));

        again.StatusCode.ShouldBe(HttpStatusCode.Created, await again.Content.ReadAsStringAsync(Ct));
        (await PreviewAsync(h.Owner, account))[0].Status.ShouldBe("AlreadyImported");
        (await ImportAsync(h.Owner, Guid.NewGuid(), account, Row(candidates[0]))).StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    /// <summary>A row voided in another envelope's privacy scope stays marked, and its identical twin does not.</summary>
    [Fact]
    public async Task Preview_RowVoidedInAnotherScopeOfTheCaller_IsVoidedEarlier()
    {
        var h = await _scenario.NewHouseholdAsync();
        var shared = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var mine = await PersonalAsync(h.Owner);
        // Latin-1 keeps the file's bytes as they are.
        var lines = Encoding.Latin1.GetString(Mbank).Split("\r\n").ToList();
        var first = lines.FindIndex(l => l.StartsWith("2026-10-19;", StringComparison.Ordinal));
        lines.Insert(first, lines[first]);
        var twice = Encoding.Latin1.GetBytes(string.Join("\r\n", lines));
        var candidates = await PreviewAsync(h.Owner, shared, twice);
        var created = (await (await ImportAsync(h.Owner, Guid.NewGuid(), shared, RowInto(candidates[0], mine)))
            .Content.ReadFromJsonAsync<ResultBody>(Ct))!;
        (await h.Owner.PostAsJsonAsync($"/api/budget/expenses/{created.ExpenseIds[0]}/void",
            new { clientRequestId = Guid.NewGuid(), expectedRevision = 1, reason = "not mine" }, Ct)).EnsureSuccessStatusCode();

        var again = await PreviewAsync(h.Owner, shared, twice);

        (again[1].Amount, again[1].Description).ShouldBe((again[0].Amount, again[0].Description));
        again[0].Status.ShouldBe("VoidedEarlier");
        again.Skip(1).ShouldAllBe(c => c.Status == "New");
    }

    /// <summary>Another adult's private voided import must not show in the preview.</summary>
    [Fact]
    public async Task Preview_RowVoidedByAnotherAdultInPrivate_StaysNew()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        var shared = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var hers = await PersonalAsync(bea.Client);
        var mine = await PersonalAsync(h.Owner);
        var hersRows = await PreviewAsync(bea.Client, hers);
        var created = (await (await ImportAsync(bea.Client, Guid.NewGuid(), hers, RowInto(hersRows[0], hers)))
            .Content.ReadFromJsonAsync<ResultBody>(Ct))!;
        (await bea.Client.PostAsJsonAsync($"/api/budget/expenses/{created.ExpenseIds[0]}/void",
            new { clientRequestId = Guid.NewGuid(), expectedRevision = 1, reason = "private" }, Ct)).EnsureSuccessStatusCode();

        foreach (var account in new[] { shared, mine })
        {
            var seen = await PreviewAsync(h.Owner, account);
            seen[0].SourceKey.ShouldBe(hersRows[0].SourceKey);
            seen.ShouldAllBe(c => c.Status == "New");
        }
    }

    /// <summary>A row may name its own envelope, which gets its own access, payer and duplicate rules.</summary>
    [Fact]
    public async Task Import_RowsWithTheirOwnEnvelope_GoThereUnderItsRules()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        var shared = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var mine = await PersonalAsync(h.Owner);
        var hers = await PersonalAsync(bea.Client);
        var candidates = await PreviewAsync(h.Owner, shared);
        var requestId = Guid.NewGuid();
        object[] rows = [Row(candidates[0]), RowInto(candidates[1], mine)];

        var created = await ImportAsync(h.Owner, requestId, shared, rows);
        var replay = await ImportAsync(h.Owner, requestId, shared, rows);
        var alreadyThere = await ImportAsync(h.Owner, Guid.NewGuid(), shared, Row(candidates[2]), RowInto(candidates[1], mine));
        var invisible = await ImportAsync(h.Owner, Guid.NewGuid(), shared, RowInto(candidates[2], hers));

        created.StatusCode.ShouldBe(HttpStatusCode.Created, await created.Content.ReadAsStringAsync(Ct));
        replay.StatusCode.ShouldBe(HttpStatusCode.OK);
        var ids = (await created.Content.ReadFromJsonAsync<ResultBody>(Ct))!.ExpenseIds;
        (await h.Owner.GetFromJsonAsync<PlacedBody>($"/api/budget/expenses/{ids[1]}", Ct))!.AccountId.ShouldBe(mine);
        alreadyThere.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await alreadyThere.Content.ReadAsStringAsync(Ct)).ShouldContain("Rows[1]: This row is already imported into that envelope.");
        invisible.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await CountAsync(h.Owner)).ShouldBe(2);
    }

    /// <summary>A cash withdrawal is marked as one, without a merchant, and is imported once like any row.</summary>
    [Fact]
    public async Task Import_CashWithdrawal_IsOfferedAndImportedOnce()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);

        var cash = (await PreviewAsync(h.Owner, account, Revolut)).Single(c => c.Kind == "Cash");
        (cash.Amount, cash.MerchantKey, cash.SuggestedCategory, cash.Status).ShouldBe(("200.00", null, null, "New"));
        (await ImportAsync(h.Owner, Guid.NewGuid(), account, Row(cash))).StatusCode.ShouldBe(HttpStatusCode.Created);

        (await PreviewAsync(h.Owner, account, Revolut)).Single(c => c.Kind == "Cash").Status.ShouldBe("AlreadyImported");
        (await ImportAsync(h.Owner, Guid.NewGuid(), account, Row(cash))).StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    /// <summary>A foreign row has no amount until the user gives one; another amount later does not import it again.</summary>
    [Fact]
    public async Task Import_ForeignRow_NeedsAnAmountAndIsImportedOnce()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);

        var foreign = (await PreviewAsync(h.Owner, account, Revolut)).Single(c => c.OriginalCurrency is not null);
        (foreign.Amount, foreign.OriginalAmount, foreign.OriginalCurrency, foreign.Kind).ShouldBe((null, "4.20", "EUR", "Expense"));
        foreign.Description.ShouldBe("4.20 EUR — Cafe Paris");
        (await ImportAsync(h.Owner, Guid.NewGuid(), account, Row(foreign))).StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        var created = await ImportAsync(h.Owner, Guid.NewGuid(), account, Row(foreign with { Amount = "18.10" }));
        created.StatusCode.ShouldBe(HttpStatusCode.Created, await created.Content.ReadAsStringAsync(Ct));
        var id = (await created.Content.ReadFromJsonAsync<ResultBody>(Ct))!.ExpenseIds.Single();
        var expense = (await h.Owner.GetFromJsonAsync<ExpenseBody>($"/api/budget/expenses/{id}", Ct))!;
        (expense.Amount, expense.Description).ShouldBe(("18.10", "4.20 EUR — Cafe Paris"));

        (await PreviewAsync(h.Owner, account, Revolut)).Single(c => c.OriginalCurrency is not null).Status.ShouldBe("AlreadyImported");
        (await ImportAsync(h.Owner, Guid.NewGuid(), account, Row(foreign with { Amount = "18.20" }))).StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    /// <summary>Own transfers are not offered in either direction or any currency.</summary>
    [Fact]
    public async Task Preview_OwnTransfers_AreNeverOffered()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);

        var preview = await PreviewFileAsync(h.Owner, account, Revolut);
        preview.Candidates.Select(c => c.Description).ShouldBe(["Shop", "Cash at Shop", "4.20 EUR — Cafe Paris"]);
        preview.Skipped.Select(s => s.Description).ShouldBe(["Exchanged to EUR", "Exchanged to EUR", "Top-up"]);
        preview.HasOperationTypes.ShouldBeTrue();
    }

    /// <summary>An expense of the same number in the budget's currency is no duplicate of a foreign row.</summary>
    [Fact]
    public async Task Preview_ForeignRow_IsNotComparedByItsNumber()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var shop = (await PreviewAsync(h.Owner, account, Revolut))[0];
        (await ImportAsync(h.Owner, Guid.NewGuid(), account, Row(shop with { Amount = "4.20" }))).StatusCode.ShouldBe(HttpStatusCode.Created);

        var foreign = (await PreviewAsync(h.Owner, account, Revolut)).Single(c => c.OriginalCurrency is not null);

        foreign.Status.ShouldBe("New");
    }

    /// <summary>Alior gives no types of operation, and the preview says so.</summary>
    [Fact]
    public async Task Preview_BankWithoutTypes_SaysSo()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);

        var alior = await File.ReadAllBytesAsync(Path.Join(AppContext.BaseDirectory, "Fixtures", "alior.csv"), Ct);

        (await PreviewFileAsync(h.Owner, account, alior)).HasOperationTypes.ShouldBeFalse();
    }

    private static object RowInto(CandidateBody c, Guid accountId)
        => new { c.SourceKey, c.Amount, c.OccurredOn, category = "Other", c.Description, accountId };

    private static async Task<Guid> PersonalAsync(HttpClient client)
        => (await (await client.PostAsJsonAsync("/api/budget/accounts", new { name = "Mine", visibility = "Personal" }, Ct))
            .Content.ReadFromJsonAsync<AccountBody>(Ct))!.Id;

    private sealed record PlacedBody(Guid AccountId);
    private sealed record AccountBody(Guid Id);
    private sealed record RevisionedAccountBody(Guid Id, int Revision);
    private sealed record PageBody(int TotalCount);
    private sealed record ResultBody(List<Guid> ExpenseIds, bool Created);
    private sealed record RevisionBody(string Operation);
    private sealed record ExpenseBody(string Amount, DateOnly OccurredOn, string? Description, List<RevisionBody> History);
    private sealed record CandidateBody(string SourceKey, DateOnly OccurredOn, string? Amount, string Description, string Status, string Kind,
        string? OriginalAmount, string? OriginalCurrency, string? MerchantKey, string? Merchant, string? SuggestedCategory);
    private sealed record SkippedBody(string Description);
    private sealed record PreviewBody(List<CandidateBody> Candidates, List<SkippedBody> Skipped, bool HasOperationTypes);
}
