namespace Budget.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Budget.IntegrationTests.Infrastructure;

/// <summary>#1447 — refunds over HTTP to PostgreSQL.</summary>
public sealed class BudgetRefundTests : IClassFixture<BudgetDatabaseFixture>
{
    private readonly BudgetScenario _scenario;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public BudgetRefundTests(BudgetDatabaseFixture fixture) => _scenario = new BudgetScenario(fixture.Factory);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<Guid> SpendAsync(
        HttpClient client, Guid account, string amount, Guid? payer = null, Guid[]? participants = null, object[]? lines = null, string? funding = null)
    {
        var body = new Dictionary<string, object?>
        {
            ["clientRequestId"] = Guid.NewGuid(),
            ["accountId"] = account,
            ["amount"] = amount,
            ["occurredOn"] = "2026-09-20",
            ["category"] = lines is null ? "Groceries" : null,
            ["lines"] = lines,
            ["fundingSource"] = funding ?? "Individual",
            ["paidByPersonId"] = payer,
            ["participantIds"] = participants,
        };
        var response = await client.PostAsJsonAsync("/api/budget/expenses", body.Where(f => f.Value is not null).ToDictionary(), Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<IdBody>(Ct))!.ExpenseId;
    }

    private static Task<HttpResponseMessage> RefundAsync(
        HttpClient client, Guid expense, string amount, Guid? requestId = null, string receivedOn = "2026-10-05", string? note = null, object[]? lines = null,
        int expectedRevision = 1)
        => client.PostAsJsonAsync(
            $"/api/budget/expenses/{expense}/refunds",
            new { clientRequestId = requestId ?? Guid.NewGuid(), expectedRevision, amount, receivedOn, note, lines }, Ct);

    private static async Task<Guid> RefundedAsync(HttpClient client, Guid expense, string amount, object[]? lines = null)
    {
        var response = await RefundAsync(client, expense, amount, lines: lines);
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<RefundIdBody>(Ct))!.RefundId;
    }

    private static Task<HttpResponseMessage> VoidRefundAsync(HttpClient client, Guid expense, Guid refund, int expectedRevision = 1)
        => client.PostAsJsonAsync($"/api/budget/expenses/{expense}/refunds/{refund}/void", new { expectedRevision, reason = "wrong" }, Ct);

    private static async Task<ExpenseBody> GetAsync(HttpClient client, Guid id)
        => (await client.GetFromJsonAsync<ExpenseBody>($"/api/budget/expenses/{id}", Ct))!;

    private static async Task<SummaryBody> SummaryAsync(HttpClient client, string month, string scope = "shared")
        => (await client.GetFromJsonAsync<SummaryBody>($"/api/budget/summary?month={month}&scope={scope}", Ct))!;

    private static async Task<string> NetAsync(HttpClient client, Guid person)
        => (await client.GetFromJsonAsync<SettlementBody>("/api/budget/settlement", Ct))!.Balances.Single(b => b.PersonId == person).Net;

    private async Task<(BudgetScenario.Household H, BudgetScenario.Member Bea, Guid Account)> TwoAdultsAsync()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        return (h, bea, await BudgetScenario.DefaultEnvelopeAsync(h.Owner));
    }

    private static async Task<Guid> PersonalAsync(HttpClient client)
        => (await (await client.PostAsJsonAsync("/api/budget/accounts", new { name = "Mine", visibility = "Personal" }, Ct)).Content.ReadFromJsonAsync<AccountBody>(Ct))!.Id;

    /// <summary>The design example: 120 shared by two, 40 back, before and after the other one settled up, and a full refund.</summary>
    [Fact]
    public async Task Settlement_AfterRefunds_FollowsTheDesignExample()
    {
        var (h, bea, account) = await TwoAdultsAsync();
        var id = await SpendAsync(h.Owner, account, "120.00", h.OwnerPersonId, [h.OwnerPersonId, bea.PersonId]);
        (await NetAsync(h.Owner, bea.PersonId)).ShouldBe("-60.00");

        await RefundedAsync(bea.Client, id, "40.00");
        (await NetAsync(h.Owner, bea.PersonId)).ShouldBe("-40.00");

        (await h.Owner.PostAsJsonAsync("/api/budget/settlements", new
        {
            clientRequestId = Guid.NewGuid(),
            fromPersonId = bea.PersonId,
            toPersonId = h.OwnerPersonId,
            amount = "60.00",
            paidOn = "2026-10-06",
        }, Ct)).EnsureSuccessStatusCode();
        (await NetAsync(h.Owner, bea.PersonId)).ShouldBe("20.00");

        var rest = await RefundedAsync(h.Owner, id, "80.00");
        (await NetAsync(h.Owner, bea.PersonId)).ShouldBe("60.00");
        (await NetAsync(h.Owner, h.OwnerPersonId)).ShouldBe("-60.00");

        (await VoidRefundAsync(h.Owner, id, rest)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await NetAsync(h.Owner, bea.PersonId)).ShouldBe("20.00");
    }

    /// <summary>Somebody who left the household still gets their stored share back.</summary>
    [Fact]
    public async Task Record_AfterSomebodyLeft_UsesTheStoredShares()
    {
        var (h, bea, account) = await TwoAdultsAsync();
        var id = await SpendAsync(h.Owner, account, "120.00", h.OwnerPersonId, [h.OwnerPersonId, bea.PersonId]);
        (await h.Owner.DeleteAsync($"/api/households/{h.Id}/members/{bea.PersonId}", Ct)).EnsureSuccessStatusCode();

        await RefundedAsync(h.Owner, id, "40.00");

        (await NetAsync(h.Owner, bea.PersonId)).ShouldBe("-40.00");
        (await GetAsync(h.Owner, id)).Refunds.Single().Shares.ShouldBe([new(h.OwnerPersonId, "20.00"), new(bea.PersonId, "20.00")], ignoreOrder: true);
    }

    /// <summary>A refund lowers the month it came back in, per envelope and category, also below zero; the purchase month stays.</summary>
    [Fact]
    public async Task Summary_RefundInAnotherMonth_CountsWhenReceived()
    {
        var (h, _, account) = await TwoAdultsAsync();
        var id = await SpendAsync(
            h.Owner, account, "100.00", lines: [new { category = "Groceries", amount = "70.00" }, new { category = "Health", amount = "30.00" }], funding: "HouseholdFunds");
        (await h.Owner.PutAsJsonAsync($"/api/budget/accounts/{account}/limits/2026-10", new { amount = "50.00" }, Ct)).EnsureSuccessStatusCode();
        await RefundedAsync(h.Owner, id, "20.00");
        var voided = await RefundedAsync(h.Owner, id, "10.00");
        (await VoidRefundAsync(h.Owner, id, voided)).EnsureSuccessStatusCode();

        var september = await SummaryAsync(h.Owner, "2026-09");
        var october = await SummaryAsync(h.Owner, "2026-10");

        (september.TotalGross, september.TotalRefunded, september.TotalSpent).ShouldBe(("100.00", "0.00", "100.00"));
        (october.TotalGross, october.TotalRefunded, october.TotalSpent, october.Difference).ShouldBe(("0.00", "20.00", "-20.00", "20.00"));
        october.Envelopes.Single(e => e.AccountId == account).ShouldBe(new EnvelopeBody(account, "0.00", "20.00", "-20.00", "70.00", false));
        october.Categories.ShouldBe([new("Groceries", "0.00", "14.00", "-14.00"), new("Health", "0.00", "6.00", "-6.00")], ignoreOrder: true);
        (await h.Owner.GetFromJsonAsync<SettlementBody>("/api/budget/settlement", Ct))!.Balances.ShouldBeEmpty();
    }

    /// <summary>An archived envelope still takes a refund, and then shows in the month of the refund.</summary>
    [Fact]
    public async Task ArchivedEnvelope_TakesARefund_AndIsListed()
    {
        var (h, _, _) = await TwoAdultsAsync();
        var account = await PersonalAsync(h.Owner);
        var id = await SpendAsync(h.Owner, account, "30.00");
        (await h.Owner.PostAsJsonAsync($"/api/budget/accounts/{account}/archive", new { expectedRevision = 1 }, Ct)).EnsureSuccessStatusCode();
        (await SummaryAsync(h.Owner, "2026-10", "personal")).Envelopes.ShouldNotContain(e => e.AccountId == account);

        await RefundedAsync(h.Owner, id, "30.00");

        (await SummaryAsync(h.Owner, "2026-10", "personal")).Envelopes.Single(e => e.AccountId == account).Spent.ShouldBe("-30.00");
    }

    /// <summary>The expense shows its refunds with what each person and category got back, and the list shows the sum.</summary>
    [Fact]
    public async Task GetExpense_WithRefunds_ShowsThem()
    {
        var (h, bea, account) = await TwoAdultsAsync();
        var id = await SpendAsync(h.Owner, account, "100.00", h.OwnerPersonId, [h.OwnerPersonId, bea.PersonId]);
        (await RefundAsync(bea.Client, id, "10.00", note: " two   jars ")).StatusCode.ShouldBe(HttpStatusCode.Created);
        var second = await RefundedAsync(h.Owner, id, "5.00");
        (await VoidRefundAsync(h.Owner, id, second)).EnsureSuccessStatusCode();

        var expense = await GetAsync(h.Owner, id);

        expense.Refunded.ShouldBe("10.00");
        expense.Refunds.Select(r => (r.Amount, r.ReceivedOn, r.Note, r.AddedByPersonId, r.IsVoided, r.VoidReason)).ShouldBe(
            [("10.00", "2026-10-05", "two jars", bea.PersonId, false, null), ("5.00", "2026-10-05", null, h.OwnerPersonId, true, "wrong")]);
        expense.Refunds[0].Shares.Select(s => s.Amount).ShouldBe(["5.00", "5.00"]);
        expense.Refunds[0].Lines.ShouldBe([new("Groceries", "10.00")]);
        (await h.Owner.GetFromJsonAsync<ListBody>("/api/budget/expenses", Ct))!.Items.Single().Refunded.ShouldBe("10.00");
    }

    /// <summary>A retry gives the first answer, also after a later change; the same key for something else is a 409.</summary>
    [Fact]
    public async Task Record_Retry_RecordsOnce()
    {
        var (h, _, account) = await TwoAdultsAsync();
        var id = await SpendAsync(h.Owner, account, "100.00", funding: "HouseholdFunds");
        var other = await SpendAsync(h.Owner, account, "100.00", funding: "HouseholdFunds");
        var key = Guid.NewGuid();

        var first = await RefundAsync(h.Owner, id, "60.00", key);
        var refund = (await first.Content.ReadFromJsonAsync<RefundIdBody>(Ct))!.RefundId;
        var again = await RefundAsync(h.Owner, id, "60", key);

        (first.StatusCode, again.StatusCode).ShouldBe((HttpStatusCode.Created, HttpStatusCode.OK));
        (await again.Content.ReadFromJsonAsync<RefundIdBody>(Ct))!.RefundId.ShouldBe(refund);
        (await RefundAsync(h.Owner, id, "60.00", key, note: "x")).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await RefundAsync(h.Owner, other, "60.00", key)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await GetAsync(h.Owner, id)).Refunded.ShouldBe("60.00");

        (await VoidRefundAsync(h.Owner, id, refund)).EnsureSuccessStatusCode();
        var late = await RefundAsync(h.Owner, id, "60.00", key);
        (await late.Content.ReadFromJsonAsync<RefundIdBody>(Ct)).ShouldBe(new RefundIdBody(refund, 1));
    }

    /// <summary>Of refunds sent at the same time only as many are recorded as fit the expense.</summary>
    [Fact]
    public async Task Record_AtTheSameTime_StaysWithinTheExpense()
    {
        var (h, bea, account) = await TwoAdultsAsync();
        var id = await SpendAsync(h.Owner, account, "100.00", h.OwnerPersonId, [h.OwnerPersonId, bea.PersonId]);

        var answers = await Task.WhenAll(Enumerable.Range(0, 6).Select(i => RefundAsync(i % 2 == 0 ? h.Owner : bea.Client, id, "40.00")));

        answers.Count(a => a.StatusCode == HttpStatusCode.Created).ShouldBe(2);
        answers.Count(a => a.StatusCode == HttpStatusCode.UnprocessableEntity).ShouldBe(4);
        (await GetAsync(h.Owner, id)).Refunded.ShouldBe("80.00");
    }

    /// <summary>A refund and a void of the expense at the same time never both succeed.</summary>
    [Fact]
    public async Task RecordAndVoidExpense_AtTheSameTime_OnlyOneWins()
    {
        var (h, _, account) = await TwoAdultsAsync();
        for (var i = 0; i < 5; i++)
        {
            var id = await SpendAsync(h.Owner, account, "100.00", funding: "HouseholdFunds");
            var refund = RefundAsync(h.Owner, id, "40.00");
            var voided = h.Owner.PostAsJsonAsync(
                $"/api/budget/expenses/{id}/void", new { clientRequestId = Guid.NewGuid(), expectedRevision = 1, reason = "double" }, Ct);
            await Task.WhenAll(refund, voided);

            new[] { (await refund).IsSuccessStatusCode, (await voided).IsSuccessStatusCode }.Count(ok => ok).ShouldBe(1);
        }
    }

    /// <summary>A refund and a lower amount at the same time never both succeed, or more could come back than was paid.</summary>
    [Fact]
    public async Task RecordAndCorrectExpense_AtTheSameTime_OnlyOneWins()
    {
        var (h, _, account) = await TwoAdultsAsync();
        for (var i = 0; i < 5; i++)
        {
            var id = await SpendAsync(h.Owner, account, "100.00", funding: "HouseholdFunds");
            var refund = RefundAsync(h.Owner, id, "40.00");
            var corrected = h.Owner.PutAsJsonAsync($"/api/budget/expenses/{id}", new
            {
                clientRequestId = Guid.NewGuid(),
                expectedRevision = 1,
                reason = "typo",
                amount = "10.00",
                occurredOn = "2026-09-20",
                category = "Groceries",
                fundingSource = "HouseholdFunds",
            }, Ct);
            await Task.WhenAll(refund, corrected);

            new[] { (await refund).IsSuccessStatusCode, (await corrected).IsSuccessStatusCode }.Count(ok => ok).ShouldBe(1);
        }
    }

    /// <summary>With a refund the amount cannot change and the expense cannot be voided, but the note can.</summary>
    [Fact]
    public async Task ChangeExpense_WithARefund_IsLimited()
    {
        var (h, _, account) = await TwoAdultsAsync();
        var id = await SpendAsync(h.Owner, account, "100.00", funding: "HouseholdFunds");
        await RefundedAsync(h.Owner, id, "40.00");

        Task<HttpResponseMessage> Correct(string amount, int revision) => h.Owner.PutAsJsonAsync($"/api/budget/expenses/{id}", new
        {
            clientRequestId = Guid.NewGuid(),
            expectedRevision = revision,
            reason = "typo",
            amount,
            occurredOn = "2026-09-20",
            category = "Groceries",
            fundingSource = "HouseholdFunds",
            description = "new note",
            merchant = "Lidl",
        }, Ct);
        var refused = await Correct("90.00", 1);
        var voided = await h.Owner.PostAsJsonAsync(
            $"/api/budget/expenses/{id}/void", new { clientRequestId = Guid.NewGuid(), expectedRevision = 1, reason = "double" }, Ct);

        (refused.StatusCode, voided.StatusCode).ShouldBe((HttpStatusCode.UnprocessableEntity, HttpStatusCode.UnprocessableEntity));
        (await refused.Content.ReadFromJsonAsync<ProblemBody>(Ct))!.Code.ShouldBe("budget.expense_has_refunds");
        (await Correct("100.00", 1)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await GetAsync(h.Owner, id)).Refunded.ShouldBe("40.00");
        (await RefundAsync(h.Owner, id, "10.00")).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await RefundAsync(h.Owner, id, "10.00", expectedRevision: 2)).StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    /// <summary>Nobody else can see, refund or void a refund on a private expense, and it is in none of their sums.</summary>
    [Fact]
    public async Task PrivateExpense_RefundStaysPrivate()
    {
        var (h, bea, _) = await TwoAdultsAsync();
        var id = await SpendAsync(bea.Client, await PersonalAsync(bea.Client), "30.00");
        var refund = await RefundedAsync(bea.Client, id, "10.00");
        var stranger = await _scenario.NewHouseholdAsync();

        foreach (var client in new[] { h.Owner, stranger.Owner })
        {
            (await RefundAsync(client, id, "1.00")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
            (await VoidRefundAsync(client, id, refund)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
            (await SummaryAsync(client, "2026-10")).TotalRefunded.ShouldBe("0.00");
            (await SummaryAsync(client, "2026-10", "personal")).TotalRefunded.ShouldBe("0.00");
        }

        (await SummaryAsync(bea.Client, "2026-10", "personal")).TotalRefunded.ShouldBe("10.00");
        (await h.Owner.GetFromJsonAsync<SettlementBody>("/api/budget/settlement", Ct))!.Balances.ShouldBeEmpty();
    }

    /// <summary>A refund is voided only through its own expense; repeating it changes nothing.</summary>
    [Fact]
    public async Task VoidRefund_OtherExpenseOrRepeated()
    {
        var (h, _, account) = await TwoAdultsAsync();
        var id = await SpendAsync(h.Owner, account, "100.00", funding: "HouseholdFunds");
        var other = await SpendAsync(h.Owner, account, "100.00", funding: "HouseholdFunds");
        var refund = await RefundedAsync(h.Owner, id, "40.00");

        (await VoidRefundAsync(h.Owner, other, refund)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await VoidRefundAsync(h.Owner, id, refund, 2)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await VoidRefundAsync(h.Owner, id, refund)).StatusCode.ShouldBe(HttpStatusCode.OK);
        var again = await VoidRefundAsync(h.Owner, id, refund);

        (await again.Content.ReadFromJsonAsync<RefundIdBody>(Ct)).ShouldBe(new RefundIdBody(refund, 2));
        (await GetAsync(h.Owner, id)).Refunded.ShouldBe("0.00");
    }

    /// <summary>Bad input is a 400 that names the field; a refund that does not fit is a 422 with a code.</summary>
    [Fact]
    public async Task Record_BadInput_IsRefused()
    {
        var (h, _, account) = await TwoAdultsAsync();
        var id = await SpendAsync(h.Owner, account, "100.00", funding: "HouseholdFunds");

        foreach (var (amount, note, lines, field) in new (string, string?, object[]?, string)[]
        {
            ("0", null, null, "Amount"), ("-5", null, null, "Amount"), ("1.001", null, null, "Amount"),
            ("5.00", new string('a', 81), null, "Note"), ("5.00", null, [], "Lines"),
        })
        {
            var response = await RefundAsync(h.Owner, id, amount, note: note, lines: lines);
            response.StatusCode.ShouldBe(HttpStatusCode.BadRequest, amount);
            (await response.Content.ReadFromJsonAsync<ProblemBody>(Ct))!.Errors!.Keys.ShouldContain(field);
        }

        var tooHigh = await RefundAsync(h.Owner, id, "100.01");
        (tooHigh.StatusCode, (await tooHigh.Content.ReadFromJsonAsync<ProblemBody>(Ct))!.Code).ShouldBe((HttpStatusCode.UnprocessableEntity, "budget.refund_too_high"));
        (await RefundAsync(h.Owner, id, "5.00", receivedOn: "2026-09-19")).StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await GetAsync(h.Owner, id)).Refunds.ShouldBeEmpty();
    }

    private sealed record IdBody(Guid ExpenseId);
    private sealed record RefundIdBody(Guid RefundId, int Revision);
    private sealed record AccountBody(Guid Id);
    private sealed record ProblemBody(string? Code, Dictionary<string, string[]>? Errors);
    private sealed record LineBody(string Category, string Amount);
    private sealed record ShareBody(Guid PersonId, string Amount);
    private sealed record RefundBody(
        string Amount, string ReceivedOn, string? Note, Guid AddedByPersonId, bool IsVoided, string? VoidReason, List<ShareBody> Shares, List<LineBody> Lines);
    private sealed record ExpenseBody(string Refunded, List<RefundBody> Refunds);
    private sealed record ListBody(List<ExpenseBody> Items);
    private sealed record EnvelopeBody(Guid AccountId, string Gross, string Refunded, string Spent, string? Remaining, bool IsOverspent);
    private sealed record CategoryBody(string Category, string Gross, string Refunded, string Spent);
    private sealed record SummaryBody(
        string TotalGross, string TotalRefunded, string TotalSpent, string Difference, List<EnvelopeBody> Envelopes, List<CategoryBody> Categories);
    private sealed record BalanceBody(Guid PersonId, string Net);
    private sealed record SettlementBody(List<BalanceBody> Balances);
}
