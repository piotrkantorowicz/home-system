namespace DietPlanner.Application.Commands.ValidateImport;

/// <summary>
/// The values an import finding speaks of, unformatted, so a client can write the sentence in its own language.
/// Only those that the finding's code uses are set.
/// </summary>
/// <param name="Name">Name of the product, recipe, meal type or slot; for an unreadable date, the text as it is in the file.</param>
/// <param name="Recipe">Name of the recipe an ingredient belongs to.</param>
/// <param name="Date">Calendar day in ISO 8601 (<c>yyyy-MM-dd</c>).</param>
/// <param name="Unit">Unit as written in the file.</param>
/// <param name="Position">Place in its list, counted from 1, of an item without a name.</param>
/// <param name="Value">The number found, or the number that is assumed instead of a missing one.</param>
/// <param name="Max">The highest number allowed.</param>
/// <param name="Fields">Names of the import file's fields that are meant, e.g. <c>caloriesPer100g</c>.</param>
/// <param name="Slots">Names of meal slots.</param>
public sealed record ImportIssueValuesDto(
    string? Name = null,
    string? Recipe = null,
    string? Date = null,
    string? Unit = null,
    int? Position = null,
    decimal? Value = null,
    decimal? Max = null,
    IReadOnlyList<string>? Fields = null,
    IReadOnlyList<string>? Slots = null);
