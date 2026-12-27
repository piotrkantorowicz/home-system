namespace DietPlanner.IntegrationTests.Mcp;

using DietPlanner.IntegrationTests.Infrastructure;
using DietPlanner.Mcp;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using ModelContextProtocol;
using ModelContextProtocol.Server;

/// <summary>What the client reads and what the host logs when a tool fails over <c>/mcp</c>.</summary>
public sealed class McpErrorLoggingTests(DatabaseFixture db) : IClassFixture<DatabaseFixture>
{
    private const string SdkError = "Error ModelContextProtocol.Server.McpServer:";

    /// <summary>An expected tool error reaches the client with its reason and is not logged as a server error.</summary>
    [Fact]
    public async Task CallTool_WhenErrorIsExpected_ReturnsReasonWithoutErrorLog()
    {
        var (text, lines) = await CallFailingToolAsync(new McpException("Pick another name."));

        text.ShouldBe("An error occurred invoking 'fail': Pick another name.");
        lines.ShouldNotContain(l => l.StartsWith(SdkError));
        lines.ShouldContain(l => l.Contains("MCP tool fail finished with McpException"));
    }

    /// <summary>An unexpected exception stays a logged server error and its message stays out of the reply.</summary>
    [Fact]
    public async Task CallTool_WhenErrorIsUnexpected_HidesReasonAndLogsError()
    {
        var (text, lines) = await CallFailingToolAsync(new InvalidOperationException("connection string"));

        text.ShouldBe("An error occurred invoking 'fail'.");
        lines.ShouldContain(l => l.StartsWith(SdkError) && l.Contains("connection string"));
    }

    private async Task<(string Text, IReadOnlyList<string> Lines)> CallFailingToolAsync(Exception failure)
    {
        using var logs = new CapturingLoggerProvider();
        using var host = new McpTestHost(db.ConnectionString, services =>
        {
            services.AddSingleton<ILoggerProvider>(logs);
            services.AddSingleton(McpServerTool.Create(string () => throw failure, new McpServerToolCreateOptions { Name = "fail" }));
        });
        await using var client = await host.ConnectAsync($"mcp-{Guid.CreateVersion7()}", DietPlannerMcp.ReadScope);

        return (await McpTestHost.CallExpectingErrorAsync(client, "fail"), [.. logs.Lines]);
    }
}
