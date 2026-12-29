namespace Budget.IntegrationTests.Mcp;

using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using Budget.IntegrationTests.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Shared.Abstractions.Core.Domain;
using Shared.Infrastructure.Web;

/// <summary>#1225 — what the budget's write tools would clear or void, read as the caller before the tool runs.</summary>
public sealed class BudgetLossReaderTests : IClassFixture<BudgetDatabaseFixture>
{
    private readonly BudgetScenario _scenario;
    private readonly BudgetMcpHost _mcp;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public BudgetLossReaderTests(BudgetDatabaseFixture fixture)
    {
        _scenario = new BudgetScenario(fixture.Factory);
        _mcp = fixture.Mcp;
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>A description that is left out or blank is listed; one that is sent is not.</summary>
    /// <param name="description">What the call sends.</param>
    /// <param name="listed">Whether the saved one is lost.</param>
    [Theory]
    [InlineData(null, true)]
    [InlineData("  ", true)]
    [InlineData("Corner shop", false)]
    public async Task UpdateExpense_ListsADescriptionThatIsLeftOut(string? description, bool listed)
    {
        var h = await _scenario.NewHouseholdAsync();
        var id = await HouseholdExpenseAsync(h, "Market");

        var loss = await LossAsync(h.Owner, "update_expense", Update(id, "HouseholdFunds", description));

        loss.Kind.ShouldBe(ToolLoss.Cleared);
        Json(loss).ShouldBe(listed ? """{"description":"Market"}""" : "{}");
    }

    /// <summary>Moving a shared expense to household funds drops who paid and who shares it.</summary>
    [Fact]
    public async Task UpdateExpense_ToHouseholdFunds_ListsPayerAndShares()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        var id = await SharedExpenseAsync(h, bea);

        var moved = await LossAsync(h.Owner, "update_expense", Update(id, "householdfunds", null));
        var kept = await LossAsync(h.Owner, "update_expense", Update(id, "Individual", null));

        Json(moved).ShouldBe("""{"paidByPersonId":"Owner","participantIds":["Adult","Owner"]}""");
        kept.Values.ShouldBeEmpty();
    }

    /// <summary>Someone who is not sent again no longer shares the expense.</summary>
    [Fact]
    public async Task UpdateExpense_WithoutAParticipant_ListsThem()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        var id = await SharedExpenseAsync(h, bea);

        var dropped = await LossAsync(h.Owner, "update_expense", Update(id, "Individual", null, h.OwnerPersonId));
        var kept = await LossAsync(h.Owner, "update_expense", Update(id, "Individual", null, bea.PersonId, h.OwnerPersonId));

        Json(dropped).ShouldBe("""{"participantIds":["Adult"]}""");
        kept.Values.ShouldBeEmpty();
    }

    /// <summary>Without a funding source the tool makes the expense an individual one, so household funds are listed.</summary>
    [Fact]
    public async Task UpdateExpense_LeavingTheFundingSourceOut_ListsHouseholdFunds()
    {
        var h = await _scenario.NewHouseholdAsync();
        var household = await HouseholdExpenseAsync(h, "Market");
        var shared = await SharedExpenseAsync(h, await _scenario.MemberAsync(h, "Adult"));

        var loss = await LossAsync(h.Owner, "update_expense", Update(household, null, "Market"));
        var kept = await LossAsync(h.Owner, "update_expense", Update(shared, null, null));

        Json(loss).ShouldBe("""{"fundingSource":"HouseholdFunds"}""");
        kept.Values.ShouldBeEmpty();
    }

    /// <summary>A void lists the expense, and nothing when it is void already.</summary>
    [Fact]
    public async Task VoidExpense_ListsTheExpense()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        var shared = await SharedExpenseAsync(h, bea);
        var household = await HouseholdExpenseAsync(h, "Market");

        var sharedLoss = await LossAsync(h.Owner, "void_expense", new { expenseId = shared });
        var householdLoss = await LossAsync(h.Owner, "void_expense", new { expenseId = household });
        await RunAsync(h.Owner, "void_expense", new { expenseId = household, operationKey = Guid.CreateVersion7(), expectedRevision = 1, reason = "twice" });
        var again = await LossAsync(h.Owner, "void_expense", new { expenseId = household });

        sharedLoss.Kind.ShouldBe(ToolLoss.Voided);
        Json(sharedLoss).ShouldBe(
            """{"amount":"80.00","occurredOn":"2026-10-01","category":"Groceries","fundingSource":"Individual","paidByPersonId":"Owner","participantIds":["Adult","Owner"]}""");
        Json(householdLoss).ShouldBe(
            """{"amount":"42.50","occurredOn":"2026-10-01","category":"Groceries","description":"Market","fundingSource":"HouseholdFunds"}""");
        again.Values.ShouldBeEmpty();
    }

    /// <summary>A void lists that repayment and not a newer one, and nothing when it is void already.</summary>
    [Fact]
    public async Task VoidRepayment_ListsTheRepayment()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        var id = await RepaymentAsync(h, bea, "15.00", "2026-10-02", "cash");
        await RepaymentAsync(h, bea, "7.00", "2026-10-03", null);

        var loss = await LossAsync(h.Owner, "void_repayment", new { repaymentId = id });
        await RunAsync(h.Owner, "void_repayment", new { repaymentId = id, expectedRevision = 1, reason = "twice" });
        var again = await LossAsync(h.Owner, "void_repayment", new { repaymentId = id });

        loss.Kind.ShouldBe(ToolLoss.Voided);
        Json(loss).ShouldBe("""{"amount":"15.00","paidOn":"2026-10-02","fromPersonId":"Adult","toPersonId":"Owner","note":"cash"}""");
        again.Values.ShouldBeEmpty();
    }

    /// <summary>The limit of that month is listed; a month without one has nothing to lose.</summary>
    [Fact]
    public async Task ClearLimit_ListsTheLimit()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        await RunAsync(h.Owner, "set_limit", new { accountId = account, month = "2026-10", amount = "1500" });

        var loss = await LossAsync(h.Owner, "clear_limit", new { accountId = account, month = "2026-10" });
        var none = await LossAsync(h.Owner, "clear_limit", new { accountId = account, month = "2026-11" });

        loss.Kind.ShouldBe(ToolLoss.Cleared);
        Json(loss).ShouldBe("""{"amount":"1500.00"}""");
        none.Values.ShouldBeEmpty();
    }

    /// <summary>Another household's records are not found, and a child cannot read repayments through a preview.</summary>
    [Fact]
    public async Task ForeignRecords_CannotBeRead()
    {
        var h = await _scenario.NewHouseholdAsync();
        var bea = await _scenario.MemberAsync(h, "Adult");
        var child = await _scenario.MemberAsync(h, "Child");
        var expense = await HouseholdExpenseAsync(h, "Market");
        var repayment = await RepaymentAsync(h, bea, "15.00", "2026-10-02", null);
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var stranger = (await _scenario.NewHouseholdAsync()).Owner;

        await Should.ThrowAsync<NotFoundException>(() => LossAsync(stranger, "update_expense", Update(expense, "HouseholdFunds", null)));
        await Should.ThrowAsync<NotFoundException>(() => LossAsync(stranger, "void_expense", new { expenseId = expense }));
        await Should.ThrowAsync<NotFoundException>(() => LossAsync(stranger, "void_repayment", new { repaymentId = repayment }));
        await Should.ThrowAsync<NotFoundException>(() => LossAsync(stranger, "clear_limit", new { accountId = account, month = "2026-10" }));
        await Should.ThrowAsync<ForbiddenException>(() => LossAsync(child.Client, "void_repayment", new { repaymentId = repayment }));
    }

    private McpToolInvoker Invoker => _mcp.Services.GetRequiredService<McpToolInvoker>();

    private static ClaimsPrincipal User(HttpClient rest)
        => new(new ClaimsIdentity([new Claim("sub", BudgetMcpHost.Subject(rest))], "test"));

    private static Dictionary<string, JsonElement> Args(object args)
        => JsonSerializer.SerializeToElement(args).EnumerateObject().ToDictionary(p => p.Name, p => p.Value);

    private static string Json(ToolLoss loss) => JsonSerializer.Serialize(loss.Values);

    private async Task<ToolLoss> LossAsync(HttpClient rest, string tool, object args)
        => (await Invoker.ReadLossAsync(User(rest), tool, Args(args), Ct)).ShouldNotBeNull();

    private async Task RunAsync(HttpClient rest, string tool, object args)
        => (await Invoker.InvokeAsync(User(rest), tool, Args(args), Ct)).IsError.ShouldNotBe(true);

    private static object Update(Guid id, string? fundingSource, string? description, params Guid[] participantIds) => new
    {
        expenseId = id,
        expectedRevision = 1,
        reason = "typo",
        amount = "45.00",
        occurredOn = "2026-10-01",
        category = "Groceries",
        fundingSource,
        participantIds,
        description,
    };

    private static async Task<Guid> HouseholdExpenseAsync(BudgetScenario.Household h, string description)
        => await PostAsync(h.Owner, "/api/budget/expenses", new
        {
            clientRequestId = Guid.CreateVersion7(),
            accountId = await BudgetScenario.DefaultEnvelopeAsync(h.Owner),
            amount = "42.50",
            occurredOn = "2026-10-01",
            category = "Groceries",
            fundingSource = "HouseholdFunds",
            description,
        }, "expenseId");

    private static async Task<Guid> SharedExpenseAsync(BudgetScenario.Household h, BudgetScenario.Member other)
        => await PostAsync(h.Owner, "/api/budget/expenses", new
        {
            clientRequestId = Guid.CreateVersion7(),
            accountId = await BudgetScenario.DefaultEnvelopeAsync(h.Owner),
            amount = "80.00",
            occurredOn = "2026-10-01",
            category = "Groceries",
            fundingSource = "Individual",
            paidByPersonId = h.OwnerPersonId,
            participantIds = new[] { h.OwnerPersonId, other.PersonId },
        }, "expenseId");

    private static Task<Guid> RepaymentAsync(BudgetScenario.Household h, BudgetScenario.Member from, string amount, string paidOn, string? note)
        => PostAsync(h.Owner, "/api/budget/settlements", new
        {
            clientRequestId = Guid.CreateVersion7(),
            fromPersonId = from.PersonId,
            toPersonId = h.OwnerPersonId,
            amount,
            paidOn,
            note,
        }, "repaymentId");

    private static async Task<Guid> PostAsync(HttpClient client, string path, object body, string idName)
    {
        var response = await client.PostAsJsonAsync(path, body, Ct);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty(idName).GetGuid();
    }
}
