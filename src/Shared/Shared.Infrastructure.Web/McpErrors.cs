namespace Shared.Infrastructure.Web;

using ModelContextProtocol;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Turns expected application failures into tool errors the agent can act on. Anything else stays
/// an unexpected error, which the SDK reports without its message.
/// </summary>
public static class McpErrors
{
    /// <summary>Key in <see cref="Exception.Data"/> under which the thrown <see cref="McpException"/> keeps what kind of failure it was.</summary>
    internal const string KindKey = "kind";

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
            throw Failure("invalid", string.Join(" ", ex.Errors.Select(e => $"{e.PropertyName}: {e.ErrorMessage}")));
        }
        catch (Exception ex) when (ex is DomainException or ConflictException or ForbiddenException or NotFoundException)
        {
            string kind = ex switch
            {
                NotFoundException => "not_found",
                ForbiddenException => "forbidden",
                ConflictException => "conflict",
                _ => "rule",
            };
            throw Failure(kind, ex.Message);
        }
    }

    private static McpException Failure(string kind, string message)
    {
        var failure = new McpException(message);
        failure.Data[KindKey] = kind;
        return failure;
    }
}
