namespace Assistant.IntegrationTests.Infrastructure;

using Microsoft.AspNetCore.Authorization;
using ModelContextProtocol.Server;

/// <summary>A read tool whose result has as many characters as the caller asks for.</summary>
public static class LargeResultTool
{
    /// <summary>The tool's name.</summary>
    public const string Name = "large_result_tool";

    /// <summary>Creates the tool.</summary>
    /// <returns>The registered form.</returns>
    public static McpServerTool Create() => McpServerTool.Create(Read, new McpServerToolCreateOptions { Name = Name, ReadOnly = true });

    [Authorize(Policy = "mcp:test:read")]
    private static string Read(char letter, int length) => new(letter, length);
}
