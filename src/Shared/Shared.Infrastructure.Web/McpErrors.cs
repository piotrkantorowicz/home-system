namespace Shared.Infrastructure.Web;

using ModelContextProtocol;
using ModelContextProtocol.Protocol;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Turns expected application failures into tool errors the agent can act on. Anything else stays
/// an unexpected error, which the SDK reports without its message.
/// </summary>
public static class McpErrors
{
    /// <summary>Runs <paramref name="action"/>, mapping validation and domain failures to <see cref="McpException"/>.</summary>
    /// <typeparam name="T">The tool result type.</typeparam>
    /// <param name="action">The dispatcher call.</param>
    /// <returns>The tool result.</returns>
    public static async Task<T> AsToolErrorsAsync<T>(Func<Task<T>> action)
    {
        ArgumentNullException.ThrowIfNull(action);

        try
        {
            return await action();
        }
        catch (CommandValidationException ex)
        {
            throw new McpException(string.Join(" ", ex.Errors.Select(e => $"{e.PropertyName}: {e.ErrorMessage}")));
        }
        catch (Exception ex) when (ex is DomainException or ConflictException or ForbiddenException or NotFoundException)
        {
            throw new McpException(ex.Message);
        }
    }

    /// <summary>The error result for an expected tool failure, worded as the SDK words it.</summary>
    /// <param name="tool">The tool that failed.</param>
    /// <param name="error">The expected failure; its message is meant for the caller.</param>
    /// <returns>A result with <c>IsError</c> set.</returns>
    public static CallToolResult ToResult(string tool, McpException error)
    {
        ArgumentNullException.ThrowIfNull(error);

        return ToResult($"An error occurred invoking '{tool}': {error.Message}");
    }

    internal static CallToolResult ToResult(string message)
        => new() { IsError = true, Content = [new TextContentBlock { Text = message }] };
}
