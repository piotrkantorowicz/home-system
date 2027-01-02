namespace Budget.IntegrationTests.Api;

using System.Net.Http.Json;
using Budget.IntegrationTests.Infrastructure;
using global::Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

/// <summary>#1434 — after going back to the version before budgets had their own categories, history is still readable.</summary>
public sealed class BudgetCategoryRollbackTests : IClassFixture<BudgetDatabaseFixture>
{
    private readonly BudgetDatabaseFixture _databases;
    private readonly BudgetScenario _scenario;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public BudgetCategoryRollbackTests(BudgetDatabaseFixture fixture)
    {
        _databases = fixture;
        _scenario = new BudgetScenario(fixture.Factory);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<Guid> SpendAsync(HttpClient client, Guid accountId, string category)
    {
        var response = await client.PostAsJsonAsync("/api/budget/expenses", new
        {
            clientRequestId = Guid.NewGuid(),
            accountId,
            amount = "10.00",
            occurredOn = "2026-10-01",
            category,
            fundingSource = "HouseholdFunds",
        }, Ct);
        response.IsSuccessStatusCode.ShouldBeTrue(await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<ExpenseIdBody>(Ct))!.ExpenseId;
    }

    /// <summary>The model of the version before reads new history: a built-in category as itself, an added one as Other.</summary>
    [Fact]
    public async Task PreviousVersion_NewRows_AreReadable()
    {
        var h = await _scenario.NewHouseholdAsync();
        var envelope = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);
        var added = await h.Owner.PostAsJsonAsync("/api/budget/categories", new { name = "Pets", icon = "paw-print", colour = "teal" }, Ct);
        var code = (await added.Content.ReadFromJsonAsync<CategoryBody>(Ct))!.Code;
        var builtIn = await SpendAsync(h.Owner, envelope, "Transport");
        var own = await SpendAsync(h.Owner, envelope, code);

        await using var before = new PreviousVersionContext(
            new DbContextOptionsBuilder<PreviousVersionContext>().UseNpgsql(_databases.BudgetConnectionString).Options);
        var revisions = await before.Revisions.AsNoTracking()
            .Where(r => r.ExpenseId == builtIn || r.ExpenseId == own)
            .ToDictionaryAsync(r => r.ExpenseId, Ct);

        (revisions[builtIn].Request.Category, revisions[builtIn].Snapshot.Category).ShouldBe((ExpenseCategory.Transport, ExpenseCategory.Transport));
        (revisions[own].Request.Category, revisions[own].Snapshot.Category).ShouldBe((ExpenseCategory.Other, ExpenseCategory.Other));
        revisions[own].Snapshot.Amount.ShouldBe(10m);
    }

    /// <summary>A split expense shows under its main category there: the expense row and its history say the same.</summary>
    [Fact]
    public async Task PreviousVersion_SplitExpense_ShowsItsMainCategory()
    {
        var h = await _scenario.NewHouseholdAsync();
        var response = await h.Owner.PostAsJsonAsync("/api/budget/expenses", new
        {
            clientRequestId = Guid.NewGuid(),
            accountId = await BudgetScenario.DefaultEnvelopeAsync(h.Owner),
            amount = "10.00",
            occurredOn = "2026-10-01",
            lines = new[] { new { category = "Groceries", amount = "4.00" }, new { category = "Transport", amount = "6.00" } },
            merchant = "Shell",
            fundingSource = "HouseholdFunds",
        }, Ct);
        response.IsSuccessStatusCode.ShouldBeTrue(await response.Content.ReadAsStringAsync(Ct));
        var id = (await response.Content.ReadFromJsonAsync<ExpenseIdBody>(Ct))!.ExpenseId;

        await using var before = new PreviousVersionContext(
            new DbContextOptionsBuilder<PreviousVersionContext>().UseNpgsql(_databases.BudgetConnectionString).Options);
        var revision = await before.Revisions.AsNoTracking().SingleAsync(r => r.ExpenseId == id, Ct);

        (revision.Request.Category, revision.Snapshot.Category, revision.Snapshot.Amount).ShouldBe((ExpenseCategory.Transport, ExpenseCategory.Transport, 10m));
        (await before.Database.SqlQuery<string>($"""SELECT category AS "Value" FROM expenses WHERE id = {id}""").SingleAsync(Ct)).ShouldBe("Transport");
    }

    private sealed record ExpenseIdBody(Guid ExpenseId);
    private sealed record CategoryBody(string Code);
}
