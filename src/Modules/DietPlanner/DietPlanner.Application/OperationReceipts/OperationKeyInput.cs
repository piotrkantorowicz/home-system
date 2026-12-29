namespace DietPlanner.Application.OperationReceipts;

using System.Text.RegularExpressions;

/// <summary>
/// Shape of a caller-chosen idempotency key: 8 to 128 letters, digits, dots, underscores, colons or hyphens (a UUID fits).
/// The empty UUID is refused: it is what a caller sends when no key was chosen, and every such request would share it.
/// </summary>
internal static partial class OperationKeyInput
{
    public const string Error = "OperationKey must be 8 to 128 letters, digits, '.', '_', ':' or '-', and not the empty UUID.";

    public static bool IsValid(string key) =>
        KeyPattern().IsMatch(key) && !(Guid.TryParse(key, out Guid id) && id == Guid.Empty);

    [GeneratedRegex("^[A-Za-z0-9._:-]{8,128}$")]
    private static partial Regex KeyPattern();
}
