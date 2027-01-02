namespace Budget.Domain.ValueObjects;

using System.Diagnostics.CodeAnalysis;

/// <summary>
/// Stable key of a category in one budget: the name of a built-in <see cref="ExpenseCategory"/>, or a generated
/// code for one that a household added. It never changes, so a rename touches no expense.
/// </summary>
public sealed record ExpenseCategoryCode
{
    /// <summary>Maximum length of a code: a UUID as hex digits.</summary>
    public const int MaxLength = 32;

    private ExpenseCategoryCode(string value) => Value = value;

    /// <summary>The code as stored and sent.</summary>
    public string Value { get; }

    /// <summary>The built-in category with this code, or <see langword="null"/> for an added one.</summary>
    public ExpenseCategory? BuiltIn => BuiltInCategories.Find(this)?.Category;

    /// <summary>
    /// The number that history stores next to the code for versions that know only built-in categories;
    /// an added category counts as <see cref="ExpenseCategory.Other"/> there.
    /// </summary>
    public ExpenseCategory LegacyCategory => BuiltIn ?? ExpenseCategory.Other;

    /// <summary>Generates the code of a category that is being added.</summary>
    public static ExpenseCategoryCode New() => new(Guid.CreateVersion7().ToString("N"));

    /// <summary>Wraps a code read from storage.</summary>
    /// <param name="value">The stored code.</param>
    public static ExpenseCategoryCode From(string value) => new(value);

    /// <summary>The code of a built-in category.</summary>
    /// <param name="category">The built-in category.</param>
    public static ExpenseCategoryCode From(ExpenseCategory category) => new(category.ToString());

    /// <summary>A built-in category is used wherever a code is expected.</summary>
    /// <param name="category">The built-in category.</param>
    public static implicit operator ExpenseCategoryCode(ExpenseCategory category) => From(category);

    /// <summary>
    /// Reads a code sent by a client, ignoring case and outer spaces. Checks the form only; whether the budget has
    /// the category is a separate question.
    /// </summary>
    /// <param name="value">The sent text.</param>
    /// <param name="code">The code in its stored form.</param>
    public static bool TryParse(string? value, [NotNullWhen(true)] out ExpenseCategoryCode? code)
    {
        string trimmed = value?.Trim() ?? "";
        code = null;
        if (trimmed.Length == MaxLength && trimmed.All(char.IsAsciiHexDigit))
            code = new ExpenseCategoryCode(trimmed.ToLowerInvariant());
        else if (Enum.GetNames<ExpenseCategory>().FirstOrDefault(n => string.Equals(n, trimmed, StringComparison.OrdinalIgnoreCase)) is { } name)
            code = new ExpenseCategoryCode(name);

        return code is not null;
    }

    /// <inheritdoc />
    public override string ToString() => Value;
}
