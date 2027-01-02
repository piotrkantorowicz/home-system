namespace Budget.UnitTests.Domain;

using global::Budget.Domain.Aggregates;
using global::Budget.Domain.Exceptions;
using global::Budget.Domain.ValueObjects;

/// <summary>#1438 — category lines and the merchant on the <c>Expense</c> aggregate.</summary>
public sealed class ExpenseSplitTests
{
    private static readonly PersonRef Alex = new(Guid.Parse("00000000-0000-0000-0000-000000000001"), "Alex");
    private static readonly CategorySplit GroceriesAndHealth = Split((ExpenseCategory.Groceries, 70), (ExpenseCategory.Health, 30));

    private static CategorySplit Split(params (ExpenseCategory Category, int Amount)[] lines)
        => CategorySplit.Of([.. lines.Select(l => new CategoryLine(l.Category, Money.FromMinorUnits(l.Amount * 100)))]);

    private static Expense Create(CategorySplit split, string? merchant = null)
        => Expense.Create(
            ExpenseId.New(), BudgetAccount.Create(BudgetAccountId.New(), BudgetId.New(), "Everyday", AccountVisibility.Household, null, TestClock.UtcNow),
            Money.FromMinorUnits(10000), split, new DateOnly(2026, 10, 1), FundingSource.HouseholdFunds, null, Alex, [],
            Guid.CreateVersion7(), TestClock.UtcNow, merchant: merchant);

    private static void Correct(Expense expense, CategorySplit split, long minorUnits = 10000, string? merchant = null)
        => expense.Update(
            expense.Revision, "typo", Money.FromMinorUnits(minorUnits), split, new DateOnly(2026, 10, 1), FundingSource.HouseholdFunds, null, [],
            Alex, Guid.CreateVersion7(), expense.Revisions.First().Request, TestClock.UtcNow, merchant: merchant);

    private static List<(string, decimal)> Lines(Expense expense)
        => [.. expense.CurrentCategoryLines().Select(l => (l.Category.Value, l.Amount)).Order()];

    /// <summary>A split expense stores its lines, and the largest one is its category; history keeps both.</summary>
    [Fact]
    public void Create_Lines_StoresThemAndTheMainCategory()
    {
        var expense = Create(GroceriesAndHealth);

        expense.Category.Value.ShouldBe("Groceries");
        Lines(expense).ShouldBe([("Groceries", 70m), ("Health", 30m)]);
        var revision = expense.Revisions.Single();
        revision.Snapshot.Lines!.Select(l => (l.CategoryCode, l.Amount)).ShouldBe([("Groceries", 70m), ("Health", 30m)]);
        revision.Request.Lines.ShouldBe(revision.Snapshot.Lines);
    }

    /// <summary>Lines that do not add up to the amount are refused, one cent is enough, and a single line too.</summary>
    [Fact]
    public void Lines_NotAddingUp_AreRefused()
    {
        Should.Throw<BudgetDomainException>(() => Create(Split((ExpenseCategory.Groceries, 70), (ExpenseCategory.Health, 29))))
            .Code.ShouldBe(BudgetErrorCodes.LinesDoNotAddUp);
        Should.Throw<BudgetDomainException>(() => Create(Split((ExpenseCategory.Groceries, 99))));
        var expense = Create(GroceriesAndHealth);
        Should.Throw<BudgetDomainException>(() => Correct(expense, GroceriesAndHealth, minorUnits: 10001));
        expense.Revision.ShouldBe(1);
    }

    /// <summary>One category for a split expense is refused, so a client that does not know lines cannot erase them.</summary>
    [Fact]
    public void Update_CategoryAloneOnASplitExpense_IsRefused()
    {
        var expense = Create(GroceriesAndHealth);

        Should.Throw<BudgetDomainException>(() => Correct(expense, ExpenseCategory.Groceries)).Code.ShouldBe(BudgetErrorCodes.ExpenseIsSplit);

        Lines(expense).Count.ShouldBe(2);
        expense.Revision.ShouldBe(1);
    }

    /// <summary>A correction replaces the lines, and a single line undoes the split.</summary>
    [Fact]
    public void Update_Lines_ReplacesThemAndOneLineUndoesTheSplit()
    {
        var expense = Create(GroceriesAndHealth);

        Correct(expense, Split((ExpenseCategory.Transport, 60), (ExpenseCategory.Health, 40)));
        expense.Category.Value.ShouldBe("Transport");
        Lines(expense).ShouldBe([("Health", 40m), ("Transport", 60m)]);

        Correct(expense, Split((ExpenseCategory.Housing, 100)));
        expense.Category.Value.ShouldBe("Housing");
        expense.CategoryLines.ShouldBeEmpty();
        expense.Revisions.Last().Snapshot.Lines.ShouldBeNull();
        Correct(expense, ExpenseCategory.Other);
        expense.Category.Value.ShouldBe("Other");
    }

    /// <summary>A void expense keeps its lines and shows them in its last revision.</summary>
    [Fact]
    public void Void_SplitExpense_KeepsTheLines()
    {
        var expense = Create(GroceriesAndHealth);

        expense.Void(1, "double", Alex, Guid.CreateVersion7(), ExpenseRequest.ForVoid(expense.BudgetAccountId.Value, expense.Id.Value, 1, "double"), TestClock.UtcNow);

        Lines(expense).Count.ShouldBe(2);
        expense.Revisions.Last().Snapshot.Lines!.Count.ShouldBe(2);
    }

    /// <summary>A correction without a merchant keeps it, an empty one clears it.</summary>
    [Fact]
    public void Update_Merchant_OmittedKeepsAndEmptyClears()
    {
        var expense = Create(ExpenseCategory.Groceries, " Lidl  Polska");
        (expense.Merchant, expense.MerchantKey).ShouldBe(("Lidl Polska", "LIDL POLSKA"));

        Correct(expense, ExpenseCategory.Groceries);
        expense.Merchant.ShouldBe("Lidl Polska");
        Correct(expense, ExpenseCategory.Groceries, merchant: "Biedronka");
        (expense.Merchant, expense.MerchantKey).ShouldBe(("Biedronka", "BIEDRONKA"));
        expense.Revisions.Last().Snapshot.Merchant.ShouldBe("Biedronka");
        Correct(expense, ExpenseCategory.Groceries, merchant: "");
        (expense.Merchant, expense.MerchantKey).ShouldBe((null, null));
    }

    /// <summary>The same lines in another order are the same request; other amounts or no lines are not.</summary>
    [Fact]
    public void Matches_ComparesLinesByCode()
    {
        static ExpenseRequest Request(string? merchant, params (string Code, decimal Amount)[] lines)
            => new("Create", Guid.Empty, "100.00", ExpenseCategory.Groceries, default, FundingSource.HouseholdFunds, null, [], CategoryCode: "Groceries", Merchant: merchant)
            {
                Lines = lines.Length == 0 ? null : [.. lines.Select(l => new CategoryLineSnapshot { CategoryCode = l.Code, Amount = l.Amount })],
            };
        var stored = Request(null, ("Groceries", 70m), ("Health", 30m));

        stored.Matches(Request(null, ("Health", 30m), ("Groceries", 70m))).ShouldBeTrue();
        stored.Matches(Request(null, ("Groceries", 69m), ("Health", 31m))).ShouldBeFalse();
        stored.Matches(Request(null)).ShouldBeFalse();
        Request("Lidl").Matches(Request("Aldi")).ShouldBeFalse();
    }
}
