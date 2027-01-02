namespace Budget.Application.Common;

using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

/// <summary>Field checks shared by adding and changing a category.</summary>
internal static class CategoryShape
{
    public static IEnumerable<ValidationError> Validate(string? name, bool nameRequired, string? icon, string? colour)
    {
        var trimmed = name?.Trim() ?? "";
        if (trimmed.Length > BudgetCategory.MaxNameLength || (nameRequired && trimmed.Length == 0))
            yield return new ValidationError("Name", $"Name must be 1–{BudgetCategory.MaxNameLength} characters.");

        if (icon is null || !CategoryAppearance.Icons.Contains(icon))
            yield return new ValidationError("Icon", $"Icon must be one of: {string.Join(", ", CategoryAppearance.Icons)}.");

        if (colour is null || !CategoryAppearance.Colours.Contains(colour))
            yield return new ValidationError("Colour", $"Colour must be one of: {string.Join(", ", CategoryAppearance.Colours)}.");
    }
}
