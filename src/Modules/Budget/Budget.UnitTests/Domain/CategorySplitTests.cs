namespace Budget.UnitTests.Domain;

using global::Budget.Domain.Exceptions;
using global::Budget.Domain.ValueObjects;

/// <summary>#1438 — the category lines of one expense.</summary>
public sealed class CategorySplitTests
{
    private static CategoryLine Line(ExpenseCategory category, long minorUnits) => new(category, Money.FromMinorUnits(minorUnits));

    /// <summary>The largest line gives the main category, whatever order the lines come in.</summary>
    [Fact]
    public void Of_Lines_MainIsTheLargest()
        => CategorySplit.Of([Line(ExpenseCategory.Groceries, 100), Line(ExpenseCategory.Transport, 300), Line(ExpenseCategory.Health, 200)])
            .Main.ShouldBe(ExpenseCategoryCode.From(ExpenseCategory.Transport));

    /// <summary>With equal lines the lower code wins, compared by ordinal value: digits come before letters.</summary>
    [Fact]
    public void Of_EqualLines_MainIsTheLowerCode()
    {
        var added = ExpenseCategoryCode.New();

        CategorySplit.Of([Line(ExpenseCategory.Transport, 100), Line(ExpenseCategory.Groceries, 100)])
            .Main.ShouldBe(ExpenseCategoryCode.From(ExpenseCategory.Groceries));
        CategorySplit.Of([Line(ExpenseCategory.Education, 100), new CategoryLine(added, Money.FromMinorUnits(100))]).Main.ShouldBe(added);
    }

    /// <summary>One line is an expense that is not split.</summary>
    [Fact]
    public void Of_OneLine_HasNoLines()
    {
        var split = CategorySplit.Of([Line(ExpenseCategory.Health, 100)]);

        split.Main.ShouldBe(ExpenseCategoryCode.From(ExpenseCategory.Health));
        split.Lines.ShouldBeEmpty();
        split.ToSnapshots().ShouldBeNull();
    }

    /// <summary>No line, a repeated category and an amount that is not positive are refused.</summary>
    [Fact]
    public void Of_BadLines_Throws()
    {
        Should.Throw<BudgetDomainException>(() => CategorySplit.Of([]));
        Should.Throw<BudgetDomainException>(() => CategorySplit.Of([Line(ExpenseCategory.Health, 100), Line(ExpenseCategory.Health, 200)]));
        Should.Throw<BudgetDomainException>(() => CategorySplit.Of([Line(ExpenseCategory.Health, 100), Line(ExpenseCategory.Other, 0)]));
    }

    /// <summary>Twenty lines are the most.</summary>
    [Fact]
    public void Of_MoreThanTwentyLines_Throws()
    {
        static List<CategoryLine> Lines(int count)
            => [.. Enumerable.Range(0, count).Select(_ => new CategoryLine(ExpenseCategoryCode.New(), Money.FromMinorUnits(1)))];

        CategorySplit.Of(Lines(20)).Lines.Count.ShouldBe(20);
        Should.Throw<BudgetDomainException>(() => CategorySplit.Of(Lines(21)));
    }
}
