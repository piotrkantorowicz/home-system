namespace HomeSystem.REST.Mcp;

using ModelContextProtocol;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;
using Shared.Infrastructure.Web;

/// <summary>
/// Answers an expected tool failure (<see cref="McpException"/>) with an error result. The SDK would send the
/// client the same text, but logs every exception that reaches it as a server error.
/// </summary>
internal static class McpExpectedErrors
{
    public static McpRequestHandler<CallToolRequestParams, CallToolResult> Filter(McpRequestHandler<CallToolRequestParams, CallToolResult> next)
        => async (context, ct) =>
        {
            try
            {
                return await next(context, ct);
            }
            // A protocol error, such as refused access, is a JSON-RPC error and not a tool result.
            catch (McpException ex) when (ex is not McpProtocolException)
            {
                return McpErrors.ToResult(context.Params?.Name ?? "?", ex);
            }
        };
}
