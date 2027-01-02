namespace Budget.UnitTests.Domain;

using global::Budget.Domain.Aggregates;
using global::Budget.Domain.Exceptions;
using global::Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>#1445 — invariants of the <c>MonthlyPlan</c> aggregate.</summary>
public sealed class MonthlyPlanTests
{
    private static readonly Guid Ann = Guid.NewGuid();
    private static readonly BudgetMonth October = BudgetMonth.Of(new DateOnly(2026, 10, 1));

    private static PlannedAmounts Amounts(
        decimal? income = null, decimal? contributions = null, decimal? toShared = null, (ExpenseCategory Category, decimal Amount)[]? categories = null)
        => new(
            ToMoney(income), ToMoney(contributions), ToMoney(toShared),
            (categories ?? []).ToDictionary(c => ExpenseCategoryCode.From(c.Category), c => Money.FromDecimal(c.Amount)));

    private static Money? ToMoney(decimal? amount) => amount is { } value ? Money.FromDecimal(value) : null;

    private static MonthlyPlan Plan(Guid? owner, PlannedAmounts amounts)
        => MonthlyPlan.Create(MonthlyPlanId.New(), BudgetId.New(), owner, October, amounts, TestClock.UtcNow);

    private static Dictionary<string, decimal> Categories(MonthlyPlan plan) => plan.Categories.ToDictionary(c => c.Category.Value, c => c.Amount);

    /// <summary>Nothing is required, and a planned zero is kept apart from no plan.</summary>
    [Fact]
    public void Create_WithOnlyAZero_KeepsTheZero()
    {
        var plan = Plan(null, Amounts(categories: [(ExpenseCategory.Health, 0m)]));

        plan.Revision.ShouldBe(1);
        plan.ExpectedIncome.ShouldBeNull();
        plan.ExpectedContributions.ShouldBeNull();
        Categories(plan).ShouldBe(new Dictionary<string, decimal> { ["Health"] = 0m });
    }

    /// <summary>Contributions belong to the shared plan, money for shared costs to a person's own one.</summary>
    [Fact]
    public void Create_WithAnAmountOfTheOtherKind_Throws()
    {
        Should.Throw<BudgetDomainException>(() => Plan(null, Amounts(toShared: 1m)));
        Should.Throw<BudgetDomainException>(() => Plan(Ann, Amounts(contributions: 1m)));
        Plan(null, Amounts(contributions: 1m)).ExpectedContributions.ShouldBe(1m);
        Plan(Ann, Amounts(toShared: 1m)).ToSharedCosts.ShouldBe(1m);
    }

    /// <summary>A change replaces everything: what is left out is not planned any more.</summary>
    [Fact]
    public void Change_ReplacesTheWholePlan()
    {
        var plan = Plan(Ann, Amounts(income: 100m, toShared: 50m, categories: [(ExpenseCategory.Health, 10m), (ExpenseCategory.Groceries, 20m)]));

        plan.Change(Amounts(income: 90m, categories: [(ExpenseCategory.Groceries, 25m), (ExpenseCategory.Transport, 5m)]), 1, TestClock.UtcNow);

        (plan.Revision, plan.ExpectedIncome, plan.ToSharedCosts).ShouldBe((2, 90m, null));
        Categories(plan).ShouldBe(new Dictionary<string, decimal> { ["Groceries"] = 25m, ["Transport"] = 5m }, ignoreOrder: true);
    }

    /// <summary>A change that was made on an older version is refused and changes nothing.</summary>
    [Fact]
    public void Change_WithAnOldRevision_Throws()
    {
        var plan = Plan(null, Amounts(income: 100m));
        plan.Change(Amounts(income: 110m), 1, TestClock.UtcNow);

        Should.Throw<ConflictException>(() => plan.Change(Amounts(income: 1m), 1, TestClock.UtcNow));

        (plan.Revision, plan.ExpectedIncome).ShouldBe((2, 110m));
    }

    /// <summary>Filling takes only what is empty; a planned zero is not empty.</summary>
    [Fact]
    public void FillFrom_KeepsWhatIsSet()
    {
        var plan = Plan(Ann, Amounts(income: 0m, categories: [(ExpenseCategory.Health, 0m)]));

        plan.FillFrom(Amounts(income: 100m, toShared: 50m, categories: [(ExpenseCategory.Health, 10m), (ExpenseCategory.Groceries, 20m)]), TestClock.UtcNow)
            .ShouldBeTrue();

        (plan.Revision, plan.ExpectedIncome, plan.ToSharedCosts).ShouldBe((2, 0m, 50m));
        Categories(plan).ShouldBe(new Dictionary<string, decimal> { ["Health"] = 0m, ["Groceries"] = 20m }, ignoreOrder: true);
    }

    /// <summary>When nothing was empty, the revision stays, so an open form can still be saved.</summary>
    [Fact]
    public void FillFrom_WithNothingEmpty_ChangesNothing()
    {
        var plan = Plan(null, Amounts(income: 1m, categories: [(ExpenseCategory.Health, 1m)]));

        plan.FillFrom(Amounts(income: 2m, categories: [(ExpenseCategory.Health, 2m)]), TestClock.UtcNow).ShouldBeFalse();

        plan.Revision.ShouldBe(1);
    }

    /// <summary>Each single amount that was empty counts as a change.</summary>
    [Fact]
    public void FillFrom_WithOneEmptyAmount_FillsIt()
    {
        Plan(null, Amounts()).FillFrom(Amounts(income: 2m), TestClock.UtcNow).ShouldBeTrue();
        Plan(null, Amounts()).FillFrom(Amounts(contributions: 2m), TestClock.UtcNow).ShouldBeTrue();
        Plan(Ann, Amounts()).FillFrom(Amounts(toShared: 2m), TestClock.UtcNow).ShouldBeTrue();
        Plan(null, Amounts()).FillFrom(Amounts(categories: [(ExpenseCategory.Health, 0m)]), TestClock.UtcNow).ShouldBeTrue();
    }
}
