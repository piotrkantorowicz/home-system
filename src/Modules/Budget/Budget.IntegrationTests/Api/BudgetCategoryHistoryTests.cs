namespace Budget.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Budget.IntegrationTests.Infrastructure;
using global::Budget.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

/// <summary>
/// #1434 — history stored before budgets had their own categories holds a number instead of a code. It is read
/// without being rewritten. The test moves the schema back and forth, so it has the databases of its class to itself.
/// </summary>
public sealed class BudgetCategoryHistoryTests : IClassFixture<BudgetDatabaseFixture>
{
    private const string MigrationBefore = "20261223201215_AllowReimportingVoidedRows";

    private readonly BudgetDatabaseFixture _databases;
    private readonly BudgetScenario _scenario;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public BudgetCategoryHistoryTests(BudgetDatabaseFixture fixture)
    {
        _databases = fixture;
        _scenario = new BudgetScenario(fixture.Factory);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private BudgetDbContext Database()
        => new(new DbContextOptionsBuilder<BudgetDbContext>().UseNpgsql(_databases.BudgetConnectionString).Options);

    private static async Task<(HttpStatusCode Status, Guid Id)> SendAsync(HttpClient client, string url, object body)
    {
        var response = await client.PostAsJsonAsync(url, body, Ct);
        response.IsSuccessStatusCode.ShouldBeTrue(await response.Content.ReadAsStringAsync(Ct));
        return (response.StatusCode, (await response.Content.ReadFromJsonAsync<ExpenseIdBody>(Ct))!.ExpenseId);
    }

    private static object Expense(Guid accountId, string category) => new
    {
        clientRequestId = Guid.NewGuid(),
        accountId,
        amount = "10.00",
        occurredOn = "2026-10-01",
        category,
        fundingSource = "HouseholdFunds",
    };

    /// <summary>Old rows keep their category through the migration, in the list and in history, and old requests are still recognised.</summary>
    [Fact]
    public async Task Migrate_OldRows_KeepCategoryAndRecogniseRetries()
    {
        var h = await _scenario.NewHouseholdAsync();
        var create = Expense(await BudgetScenario.DefaultEnvelopeAsync(h.Owner), "Health");
        var id = (await SendAsync(h.Owner, "/api/budget/expenses", create)).Id;
        var voidUrl = $"/api/budget/expenses/{id}/void";
        var voiding = new { clientRequestId = Guid.NewGuid(), expectedRevision = 1, reason = "wrong" };
        await SendAsync(h.Owner, voidUrl, voiding);

        await using (var db = Database())
        {
            // The rows as the version before wrote them: on its schema, with only the number.
            await db.GetService<IMigrator>().MigrateAsync(MigrationBefore, Ct);
            (await db.Database.ExecuteSqlAsync(
                $"""
                 UPDATE expense_revisions
                 SET request = request - 'CategoryCode' - 'Lines' - 'Merchant', snapshot = snapshot - 'CategoryCode' - 'Lines' - 'Merchant'
                 WHERE expense_id = {id} AND snapshot ->> 'Category' = '4'
                 """, Ct)).ShouldBe(2);
            await db.Database.MigrateAsync(Ct);
        }

        var expense = (await h.Owner.GetFromJsonAsync<ExpenseBody>($"/api/budget/expenses/{id}", Ct))!;
        expense.Category.ShouldBe("Health");
        expense.Merchant.ShouldBeNull();
        expense.Lines.ShouldBe([new("Health", "10.00")]);
        expense.History.Select(r => r.Snapshot.Lines.Single()).ShouldBe([new("Health", "10.00"), new("Health", "10.00")]);
        expense.History.Select(r => r.Snapshot.Category).ShouldBe(["Health", "Health"]);
        (await SendAsync(h.Owner, "/api/budget/expenses", create)).ShouldBe((HttpStatusCode.OK, id));
        (await SendAsync(h.Owner, voidUrl, voiding)).Id.ShouldBe(id);

        await using var after = Database();
        (await after.Database.SqlQuery<int>(
            $"""SELECT count(*)::int AS "Value" FROM expense_revisions WHERE expense_id = {id} AND snapshot ->> 'CategoryCode' IS NULL""")
            .SingleAsync(Ct)).ShouldBe(2, "history is not rewritten");
    }

    private sealed record ExpenseIdBody(Guid ExpenseId);
    private sealed record ExpenseBody(string Category, string? Merchant, List<LineBody> Lines, List<RevisionBody> History);
    private sealed record RevisionBody(SnapshotBody Snapshot);
    private sealed record SnapshotBody(string Category, List<LineBody> Lines);
    private sealed record LineBody(string Category, string Amount);
}
