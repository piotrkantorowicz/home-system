namespace Shared.Infrastructure.Web;

using System.Text.Json;

/// <summary>
/// Tells what a module's write tools will remove, so a confirmation can show it. A module registers one
/// as a scoped service; it reads as the caller bound to the call, like the tools themselves.
/// </summary>
public interface IToolLossReader
{
    /// <summary>Names of the tools this reader knows.</summary>
    IReadOnlyCollection<string> Tools { get; }

    /// <summary>Reads what one call would remove. Throws when the saved values cannot be read.</summary>
    /// <param name="tool">One of <see cref="Tools"/>.</param>
    /// <param name="arguments">The arguments the tool would run with.</param>
    /// <param name="ct">Cancels the read.</param>
    /// <returns>The values that are lost.</returns>
    Task<ToolLoss> ReadAsync(string tool, IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct);
}
