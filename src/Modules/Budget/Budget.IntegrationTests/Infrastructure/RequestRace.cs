namespace Budget.IntegrationTests.Infrastructure;

using global::Budget.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

/// <summary>Makes two requests meet in the middle of their work, which starting them together does not guarantee.</summary>
internal static class RequestRace
{
    /// <summary>
    /// Keeps <c>incomes</c> readable but not writable until both requests wait, then lets them go on. Both are past
    /// their reads by then, unless a lock of their own holds the second one back.
    /// </summary>
    public static Task<(HttpResponseMessage First, HttpResponseMessage Second)> OnIncomesAsync(
        string connectionString, Func<Task<HttpResponseMessage>> first, Func<Task<HttpResponseMessage>> second, CancellationToken ct)
        => RunAsync("LOCK TABLE incomes IN SHARE MODE", connectionString, first, second, ct);

    /// <summary>The same with <c>recurring_entries</c>.</summary>
    public static Task<(HttpResponseMessage First, HttpResponseMessage Second)> OnRecurringEntriesAsync(
        string connectionString, Func<Task<HttpResponseMessage>> first, Func<Task<HttpResponseMessage>> second, CancellationToken ct)
        => RunAsync("LOCK TABLE recurring_entries IN SHARE MODE", connectionString, first, second, ct);

    /// <summary>The same with <c>recurring_expenses</c>.</summary>
    public static Task<(HttpResponseMessage First, HttpResponseMessage Second)> OnRecurringExpensesAsync(
        string connectionString, Func<Task<HttpResponseMessage>> first, Func<Task<HttpResponseMessage>> second, CancellationToken ct)
        => RunAsync("LOCK TABLE recurring_expenses IN SHARE MODE", connectionString, first, second, ct);

    private static async Task<(HttpResponseMessage First, HttpResponseMessage Second)> RunAsync(
        string lockTable, string connectionString, Func<Task<HttpResponseMessage>> first, Func<Task<HttpResponseMessage>> second, CancellationToken ct)
    {
        await using var db = new BudgetDbContext(new DbContextOptionsBuilder<BudgetDbContext>().UseNpgsql(connectionString).Options);
        await using var hold = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlRawAsync(lockTable, ct);
        var firstResponse = first();
        await WaitForBlockedRequestsAsync(db, 1, ct);
        var secondResponse = second();
        await WaitForBlockedRequestsAsync(db, 2, ct);
        await hold.RollbackAsync(ct);
        return (await firstResponse, await secondResponse);
    }

    private static async Task WaitForBlockedRequestsAsync(BudgetDbContext db, int expected, CancellationToken ct)
    {
        var waiting = 0;
        for (var attempt = 0; attempt < 200 && waiting < expected; attempt++)
        {
            // In an open transaction PostgreSQL would keep showing the connections of the first look.
            await db.Database.ExecuteSqlRawAsync("SELECT pg_stat_clear_snapshot(), pg_sleep(0.05)", ct);
            waiting = await db.Database
                .SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")
                .SingleAsync(ct);
        }

        waiting.ShouldBe(expected);
    }
}
