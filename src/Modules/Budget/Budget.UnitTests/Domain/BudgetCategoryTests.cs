namespace Budget.UnitTests.Domain;

using global::Budget.Domain.Aggregates;
using global::Budget.Domain.Exceptions;
using global::Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>Invariants of the <c>BudgetCategory</c> aggregate.</summary>
public sealed class BudgetCategoryTests
{
    private static BudgetCategory Own(string name = "Pets") => BudgetCategory.Create(BudgetCategoryId.New(), BudgetId.New(), name, "paw-print", "teal");

    private static BudgetCategory BuiltIn(ExpenseCategory category)
        => BudgetCategory.ForBuiltIn(BudgetCategoryId.New(), BudgetId.New(), BuiltInCategories.Find(category)!);

    /// <summary>An added category gets a trimmed name, a generated code and revision 1.</summary>
    [Fact]
    public void Create_ValidInput_StartsActiveWithGeneratedCode()
    {
        var category = Own("  Pets ");

        (category.Name, category.Revision, category.IsArchived).ShouldBe(("Pets", 1, false));
        category.Code.BuiltIn.ShouldBeNull();
    }

    /// <summary>Blank and too long names are refused.</summary>
    [Theory]
    [InlineData(" ")]
    [InlineData("12345678901234567890123456789012345678901")]
    public void Create_InvalidName_Throws(string name) => Should.Throw<BudgetDomainException>(() => Own(name));

    /// <summary>Icons and colours outside the lists are refused.</summary>
    [Theory]
    [InlineData("rocket", "teal")]
    [InlineData("paw-print", "#ff0000")]
    public void Create_UnknownAppearance_Throws(string icon, string colour)
        => Should.Throw<BudgetDomainException>(() => BudgetCategory.Create(BudgetCategoryId.New(), BudgetId.New(), "Pets", icon, colour));

    /// <summary>A built-in category starts at revision 0, and a blank name brings its translated name back.</summary>
    [Fact]
    public void Update_BuiltIn_SetsAndClearsTheName()
    {
        var category = BuiltIn(ExpenseCategory.Groceries);
        category.Revision.ShouldBe(0);

        category.Update("Food", category.Icon, category.Colour, 0);
        (category.Name, category.Revision).ShouldBe(("Food", 1));
        category.Update(" ", category.Icon, category.Colour, 1);
        (category.Name, category.Revision).ShouldBe((null, 2));
    }

    /// <summary>An added category has no translated name to fall back to.</summary>
    [Fact]
    public void Update_OwnWithBlankName_Throws()
    {
        var category = Own();

        Should.Throw<BudgetDomainException>(() => category.Update(null, category.Icon, category.Colour, 1));
    }

    /// <summary>The same values, and repeating archive or restore, raise no revision.</summary>
    [Fact]
    public void Change_WithoutEffect_KeepsRevision()
    {
        var category = Own();

        category.Update("Pets", "paw-print", "teal", 1);
        category.Restore(1);
        category.Revision.ShouldBe(1);
        category.Archive(1);
        category.Archive(2);
        (category.IsArchived, category.Revision).ShouldBe((true, 2));
    }

    /// <summary>A stale revision is a conflict for every change.</summary>
    [Fact]
    public void Change_StaleRevision_ThrowsConflict()
    {
        var category = Own();

        Should.Throw<ConflictException>(() => category.Update("Cats", "paw-print", "teal", 0));
        Should.Throw<ConflictException>(() => category.Archive(0));
        Should.Throw<ConflictException>(() => category.Restore(2));
    }

    /// <summary>Other can be renamed but not archived, also after the rename.</summary>
    [Fact]
    public void Archive_Other_Throws()
    {
        var category = BuiltIn(ExpenseCategory.Other);
        category.Update("Misc", category.Icon, category.Colour, 0);

        Should.Throw<BudgetDomainException>(() => category.Archive(1));
    }
}
