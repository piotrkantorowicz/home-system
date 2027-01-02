namespace Budget.Application.Common;

using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

/// <summary>Reads the category of an expense, which a client sends either as one code or as lines.</summary>
internal static class CategoryInput
{
    /// <summary>Checks the form only. The expense checks the sum, and the handler that the budget has the categories.</summary>
    public static IEnumerable<ValidationError> Validate(string? category, IReadOnlyList<ExpenseLineInput>? lines)
    {
        if (lines is null)
        {
            if (!ExpenseCategoryCode.TryParse(category, out _))
                yield return new ValidationError("Category", "Unknown category.");
            yield break;
        }

        if (category is not null)
            yield return new ValidationError("Category", "Send either a category or lines, not both.");

        if (lines.Count is 0 or > CategorySplit.MaxLines)
        {
            yield return new ValidationError("Lines", $"Send 1 to {CategorySplit.MaxLines} lines.");
            yield break;
        }

        HashSet<ExpenseCategoryCode> used = [];
        for (int i = 0; i < lines.Count; i++)
        {
            if (!ExpenseCategoryCode.TryParse(lines[i]?.Category, out var code))
                yield return new ValidationError($"Lines[{i}].Category", "Unknown category.");
            else if (!used.Add(code))
                yield return new ValidationError($"Lines[{i}].Category", "A category can only be used in one line.");

            if (!Money.TryParsePositive(lines[i]?.Amount, out _))
                yield return new ValidationError($"Lines[{i}].Amount", "Amount must be a positive number with at most two decimals, up to 9999999999.99.");
        }
    }

    /// <summary>Reads input that <see cref="Validate"/> accepted.</summary>
    public static CategorySplit Parse(string? category, IReadOnlyList<ExpenseLineInput>? lines)
        => lines is null ? CategorySplit.Of(Code(category)) : CategorySplit.Of(ParseLines(lines));

    /// <summary>The lines of already checked input.</summary>
    /// <param name="lines">Checked input.</param>
    public static List<CategoryLine> ParseLines(IReadOnlyList<ExpenseLineInput> lines) => [.. lines.Select(Line)];

    private static CategoryLine Line(ExpenseLineInput line)
        => Money.TryParsePositive(line.Amount, out var amount)
            ? new CategoryLine(Code(line.Category), amount)
            : throw new InvalidOperationException("Unvalidated amount.");

    private static ExpenseCategoryCode Code(string? category)
        => ExpenseCategoryCode.TryParse(category, out var code) ? code : throw new InvalidOperationException("Unvalidated category.");
}
