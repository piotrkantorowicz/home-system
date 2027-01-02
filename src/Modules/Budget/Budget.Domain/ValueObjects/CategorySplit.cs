namespace Budget.Domain.ValueObjects;

using Budget.Domain.Exceptions;

/// <summary>
/// The category or categories of an expense. One category has no lines, whichever way it was sent; a split has
/// 2 to <see cref="MaxLines"/>, each with a different category. The expense checks that they add up to its amount.
/// </summary>
public sealed class CategorySplit
{
    /// <summary>Most lines of one expense.</summary>
    public const int MaxLines = 20;

    private readonly long? _total;

    private CategorySplit(ExpenseCategoryCode main, IReadOnlyList<CategoryLine> lines, long? total)
    {
        Main = main;
        Lines = lines;
        _total = total;
    }

    /// <summary>The only category, or the one of the largest line; ties go to the lower code by ordinal value.</summary>
    public ExpenseCategoryCode Main { get; }

    /// <summary>The lines of a split, ordered by code; empty for one category.</summary>
    public IReadOnlyList<CategoryLine> Lines { get; }

    /// <summary>Whether it was given as lines, one line included, rather than as a category alone.</summary>
    public bool HasLineAmounts => _total is not null;

    /// <summary>Every category in use.</summary>
    public IEnumerable<ExpenseCategoryCode> Categories => Lines.Count == 0 ? [Main] : Lines.Select(l => l.Category);

    /// <summary>The whole amount in one category.</summary>
    /// <param name="category">The category.</param>
    public static CategorySplit Of(ExpenseCategoryCode category) => new(category, [], null);

    /// <summary>Lines as a client sent them. A single line is an expense that is not split.</summary>
    /// <param name="lines">1 to <see cref="MaxLines"/> lines with different categories and positive amounts.</param>
    /// <exception cref="BudgetDomainException">Too few or too many lines, a repeated category or an amount that is not positive.</exception>
    public static CategorySplit Of(IReadOnlyCollection<CategoryLine> lines)
    {
        if (lines.Count is 0 or > MaxLines)
            throw new BudgetDomainException($"An expense has 1 to {MaxLines} category lines.");
        if (lines.Select(l => l.Category).Distinct().Count() != lines.Count)
            throw new BudgetDomainException("A category can only be used in one line.");
        if (lines.Any(l => l.Amount.MinorUnits <= 0))
            throw new BudgetDomainException("The amount of a line must be positive.");

        List<CategoryLine> ordered = [.. lines.OrderBy(l => l.Category.Value, StringComparer.Ordinal)];
        return new CategorySplit(ordered.MaxBy(l => l.Amount.MinorUnits)!.Category, ordered.Count == 1 ? [] : ordered, ordered.Sum(l => l.Amount.MinorUnits));
    }

    /// <summary>A category is used wherever a split is expected.</summary>
    /// <param name="category">The category.</param>
    public static implicit operator CategorySplit(ExpenseCategoryCode category) => Of(category);

    /// <summary>A built-in category is used wherever a split is expected.</summary>
    /// <param name="category">The built-in category.</param>
    public static implicit operator CategorySplit(ExpenseCategory category) => Of(ExpenseCategoryCode.From(category));

    /// <summary>The lines as history stores them; <see langword="null"/> for one category.</summary>
    public List<CategoryLineSnapshot>? ToSnapshots()
        => Lines.Count == 0 ? null : [.. Lines.Select(l => new CategoryLineSnapshot { CategoryCode = l.Category.Value, Amount = l.Amount.Amount })];

    internal void EnsureAddsUpTo(Money amount)
    {
        if (_total is { } total && total != amount.MinorUnits)
            throw new BudgetDomainException("The category lines must add up to the amount.") { Code = BudgetErrorCodes.LinesDoNotAddUp };
    }
}
