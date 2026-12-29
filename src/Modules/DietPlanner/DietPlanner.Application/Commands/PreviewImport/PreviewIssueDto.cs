namespace DietPlanner.Application.Commands.PreviewImport;

/// <summary>
/// One finding of an import preview. The readers are assistants, so it holds the sentence but not the code and
/// values from which the UI writes its own.
/// </summary>
/// <param name="Severity"><c>error</c>, <c>warning</c> or <c>info</c>.</param>
/// <param name="Category"><c>validation</c> (bad value), <c>referential</c> (unresolved name) or <c>conflict</c> (already exists).</param>
/// <param name="Path">JSON path of the offending value, e.g. <c>recipes[2].ingredients[0].product</c>.</param>
/// <param name="Item">Name of the item involved, when it has one.</param>
/// <param name="Message">What is wrong, phrased for the end user.</param>
/// <param name="Resolution">How to fix it, when there is an obvious fix.</param>
public sealed record PreviewIssueDto(
    string Severity,
    string Category,
    string? Path,
    string? Item,
    string Message,
    string? Resolution);
