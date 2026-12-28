namespace Investments.IntegrationTests.Infrastructure;

using Npgsql;

/// <summary>Loses a race on purpose: another transaction's write is held open until the request is waiting for it.</summary>
internal static class InvestmentsRace
{
    /// <summary>
    /// Runs <paramref name="sql"/> in an open transaction, sends the request, commits once the request's own write is
    /// blocked by that transaction, and returns the answer.
    /// </summary>
    /// <param name="connectionString">The Investments database.</param>
    /// <param name="sql">The other writer's statement.</param>
    /// <param name="send">The request that has to wait for it.</param>
    public static async Task<HttpResponseMessage> BehindAsync(
        string connectionString, string sql, Func<Task<HttpResponseMessage>> send)
    {
        var ct = TestContext.Current.CancellationToken;
        await using var other = new NpgsqlConnection(connectionString);
        await other.OpenAsync(ct);
        await using var transaction = await other.BeginTransactionAsync(ct);
        await using (var write = new NpgsqlCommand(sql, other, transaction))
            await write.ExecuteNonQueryAsync(ct);

        var request = send();
        await WaitUntilBlockedByAsync(connectionString, other.ProcessID, request, ct);
        await transaction.CommitAsync(ct);

        return await request;
    }

    private static async Task WaitUntilBlockedByAsync(string connectionString, int blocker, Task request, CancellationToken ct)
    {
        await using var watcher = new NpgsqlConnection(connectionString);
        await watcher.OpenAsync(ct);
        await using var blocked = new NpgsqlCommand(
            "SELECT count(*) FROM pg_stat_activity WHERE @blocker = ANY(pg_blocking_pids(pid))", watcher);
        blocked.Parameters.AddWithValue("blocker", blocker);
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(TimeSpan.FromSeconds(30));

        while ((long)(await blocked.ExecuteScalarAsync(limit.Token))! == 0)
        {
            request.IsCompleted.ShouldBeFalse("the request answered without waiting for the other transaction");
            await Task.Delay(TimeSpan.FromMilliseconds(20), limit.Token);
        }
    }
}
