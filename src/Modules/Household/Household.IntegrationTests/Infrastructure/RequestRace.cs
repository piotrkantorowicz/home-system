namespace Household.IntegrationTests.Infrastructure;

using Household.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

/// <summary>Runs two requests at the same time and still decides which of them is saved first.</summary>
internal static class RequestRace
{
    /// <summary>
    /// Holds a lock that both requests need, lets them queue for it in the given order, and releases it. Both have read
    /// their data by then, so the second one works with what was there before the first was saved.
    /// </summary>
    public static async Task<(HttpResponseMessage First, HttpResponseMessage Second)> RunAsync(
        string connectionString,
        Func<HouseholdDbContext, Task> takeLock,
        Func<Task<HttpResponseMessage>> first,
        Func<Task<HttpResponseMessage>> second,
        CancellationToken ct)
    {
        await using var db = new HouseholdDbContext(
            new DbContextOptionsBuilder<HouseholdDbContext>().UseNpgsql(connectionString).Options);
        await using var hold = await db.Database.BeginTransactionAsync(ct);
        await takeLock(db);
        var firstResponse = first();
        await WaitForBlockedRequestsAsync(db, 1, ct);
        var secondResponse = second();
        await WaitForBlockedRequestsAsync(db, 2, ct);
        await hold.RollbackAsync(ct);
        return (await firstResponse, await secondResponse);
    }

    /// <summary>
    /// Waits until so many requests queue for a lock, on a row or an account. The tests of a class have the database to
    /// themselves.
    /// </summary>
    public static async Task WaitForBlockedRequestsAsync(HouseholdDbContext db, int expected, CancellationToken ct)
    {
        var waiting = 0;
        for (var attempt = 0; attempt < 100 && waiting < expected; attempt++)
        {
            // The caller has a transaction open, in which PostgreSQL would keep showing the connections of the first look.
            await db.Database.ExecuteSqlRawAsync("SELECT pg_stat_clear_snapshot(), pg_sleep(0.05)", ct);
            waiting = await db.Database
                .SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")
                .SingleAsync(ct);
        }

        waiting.ShouldBe(expected);
    }
}
