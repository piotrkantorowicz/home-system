namespace Shared.Infrastructure.Web;

/// <summary>What a write tool will remove, read from the saved data before it runs.</summary>
/// <param name="Kind"><see cref="Cleared"/> or <see cref="Deleted"/>.</param>
/// <param name="Values">Field name, spelled like the tool's argument, to the value that is lost; empty when nothing is.</param>
public sealed record ToolLoss(string Kind, IReadOnlyDictionary<string, object> Values)
{
    /// <summary>Fields of a record that stays.</summary>
    public const string Cleared = "cleared";

    /// <summary>The record itself.</summary>
    public const string Deleted = "deleted";
}
