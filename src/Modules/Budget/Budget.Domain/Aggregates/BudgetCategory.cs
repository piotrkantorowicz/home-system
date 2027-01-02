namespace Budget.Domain.Aggregates;

using global::Budget.Domain.Exceptions;
using global::Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// What a household added or changed about one category. A built-in category that nobody changed has no row:
/// <see cref="ForBuiltIn"/> gives its state at revision 0, and the first change makes it worth storing.
/// </summary>
public sealed class BudgetCategory : AggregateRoot<BudgetCategoryId>
{
    /// <summary>Maximum length of a category name.</summary>
    public const int MaxNameLength = 40;

    /// <summary>The most categories of its own a budget can have, archived ones included.</summary>
    public const int MaxOwnPerBudget = 100;

    private BudgetCategory() { }

    /// <summary>Adds a category with a generated code.</summary>
    /// <param name="id">Identifier for the new row.</param>
    /// <param name="budgetId">The budget it belongs to.</param>
    /// <param name="name">Display name; trimmed, 1–40 characters.</param>
    /// <param name="icon">One of <see cref="CategoryAppearance.Icons"/>.</param>
    /// <param name="colour">One of <see cref="CategoryAppearance.Colours"/>.</param>
    /// <exception cref="BudgetDomainException">The name is blank or too long, or the icon or colour is unknown.</exception>
    public static BudgetCategory Create(BudgetCategoryId id, BudgetId budgetId, string name, string icon, string colour)
    {
        EnsureAppearance(icon, colour);
        return new BudgetCategory
        {
            Id = id,
            BudgetId = budgetId,
            Code = ExpenseCategoryCode.New(),
            Name = NormalizeName(name) ?? throw InvalidName(),
            Icon = icon,
            Colour = colour,
            Revision = 1,
        };
    }

    /// <summary>The state of a built-in category that has no row yet, at revision 0.</summary>
    /// <param name="id">Identifier the row gets if it is stored.</param>
    /// <param name="budgetId">The budget it belongs to.</param>
    /// <param name="builtIn">The built-in category.</param>
    public static BudgetCategory ForBuiltIn(BudgetCategoryId id, BudgetId budgetId, BuiltInCategory builtIn)
    {
        ArgumentNullException.ThrowIfNull(builtIn);
        return new BudgetCategory { Id = id, BudgetId = budgetId, Code = builtIn.Code, Icon = builtIn.Icon, Colour = builtIn.Colour };
    }

    /// <summary>Changes the name, icon and colour. The same values write nothing.</summary>
    /// <param name="name">New name; blank gives a built-in category its translated name back.</param>
    /// <param name="icon">One of <see cref="CategoryAppearance.Icons"/>.</param>
    /// <param name="colour">One of <see cref="CategoryAppearance.Colours"/>.</param>
    /// <param name="expectedRevision">The revision the caller last saw.</param>
    /// <exception cref="ConflictException">The category changed since <paramref name="expectedRevision"/>.</exception>
    /// <exception cref="BudgetDomainException">The name is too long, or blank on an added category, or the icon or colour is unknown.</exception>
    public void Update(string? name, string icon, string colour, int expectedRevision)
    {
        EnsureRevision(expectedRevision);
        EnsureAppearance(icon, colour);
        string? normalized = NormalizeName(name);
        if (normalized is null && Code.BuiltIn is null)
            throw InvalidName();

        if ((normalized, icon, colour) == (Name, Icon, Colour))
            return;

        (Name, Icon, Colour) = (normalized, icon, colour);
        Revision++;
    }

    /// <summary>Takes the category out of new choices; expenses keep it. No-op when already archived.</summary>
    /// <param name="expectedRevision">The revision the caller last saw.</param>
    /// <exception cref="ConflictException">The category changed since <paramref name="expectedRevision"/>.</exception>
    /// <exception cref="BudgetDomainException">It is <see cref="ExpenseCategory.Other"/>, which the import falls back to.</exception>
    public void Archive(int expectedRevision)
    {
        EnsureRevision(expectedRevision);
        if (Code.BuiltIn == ExpenseCategory.Other)
            throw new BudgetDomainException("This category can be renamed but not archived.");
        if (IsArchived)
            return;

        IsArchived = true;
        Revision++;
    }

    /// <summary>Makes an archived category available again. No-op when not archived.</summary>
    /// <param name="expectedRevision">The revision the caller last saw.</param>
    /// <exception cref="ConflictException">The category changed since <paramref name="expectedRevision"/>.</exception>
    public void Restore(int expectedRevision)
    {
        EnsureRevision(expectedRevision);
        if (!IsArchived)
            return;

        IsArchived = false;
        Revision++;
    }

    private void EnsureRevision(int expectedRevision)
    {
        if (Revision != expectedRevision)
            throw new ConflictException("This category was changed by someone else. Reload and try again.");
    }

    private static string? NormalizeName(string? name)
    {
        // One form for letters with accents, so that two names that look the same are the same.
        string? trimmed = name?.Trim().Normalize();
        if (trimmed is { Length: > MaxNameLength })
            throw InvalidName();

        return string.IsNullOrEmpty(trimmed) ? null : trimmed;
    }

    private static BudgetDomainException InvalidName() => new($"A category name must be 1–{MaxNameLength} characters.");

    private static void EnsureAppearance(string icon, string colour)
    {
        if (!CategoryAppearance.Icons.Contains(icon) || !CategoryAppearance.Colours.Contains(colour))
            throw new BudgetDomainException("Choose an icon and a colour from the list.");
    }

    /// <summary>The budget this category belongs to.</summary>
    public BudgetId BudgetId { get; private set; } = default!;

    /// <summary>The key expenses store; never changes.</summary>
    public ExpenseCategoryCode Code { get; private set; } = default!;

    /// <summary>The household's name for it; <see langword="null"/> for a built-in category with its translated name.</summary>
    public string? Name { get; private set; }

    /// <summary>Icon name.</summary>
    public string Icon { get; private set; } = default!;

    /// <summary>Colour name.</summary>
    public string Colour { get; private set; } = default!;

    /// <summary>Whether it is hidden from new choices.</summary>
    public bool IsArchived { get; private set; }

    /// <summary>Increases by one on every change; 0 for a built-in category without a row.</summary>
    public int Revision { get; private set; }

    /// <summary>Concurrency token mapped to PostgreSQL's <c>xmin</c>; never set by domain logic.</summary>
    public uint Version { get; }
}
