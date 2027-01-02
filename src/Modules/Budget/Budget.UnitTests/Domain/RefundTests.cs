namespace Budget.UnitTests.Domain;

using global::Budget.Domain.Aggregates;
using global::Budget.Domain.Entities;
using global::Budget.Domain.Exceptions;
using global::Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>#1447 — refunds on the <c>Expense</c> aggregate.</summary>
public sealed class RefundTests
{
    private static readonly PersonRef Alex = new(Guid.Parse("00000000-0000-0000-0000-000000000001"), "Alex");
    private static readonly PersonRef Bea = new(Guid.Parse("00000000-0000-0000-0000-000000000002"), "Bea");
    private static readonly PersonRef Cem = new(Guid.Parse("00000000-0000-0000-0000-000000000003"), "Cem");
    private static readonly DateOnly Bought = new(2026, 9, 30);
    private static readonly BudgetAccount Envelope =
        BudgetAccount.Create(BudgetAccountId.New(), BudgetId.New(), "Everyday", AccountVisibility.Household, null, TestClock.UtcNow);

    private static CategoryLine Line(ExpenseCategory category, long minorUnits) => new(category, Money.FromMinorUnits(minorUnits));

    private static Expense Shared(long minorUnits, CategorySplit split, params PersonRef[] participants)
        => Expense.Create(
            ExpenseId.New(), Envelope, Money.FromMinorUnits(minorUnits), split, Bought, FundingSource.Individual, Alex, Alex, participants,
            Guid.CreateVersion7(), TestClock.UtcNow);

    private static Refund Refund(Expense expense, long minorUnits, CategoryLine[]? lines = null, DateOnly? receivedOn = null)
        => expense.RecordRefund(
            RefundId.New(), expense.Revision, Money.FromMinorUnits(minorUnits), receivedOn ?? Bought, null, lines, Alex, Guid.CreateVersion7(), "{}", TestClock.UtcNow);

    private static void Correct(
        Expense expense, long minorUnits = 10000, ExpenseCategory category = ExpenseCategory.Groceries, DateOnly? on = null, PersonRef? payer = null,
        PersonRef[]? participants = null, FundingSource funding = FundingSource.Individual, string? description = null, string? merchant = null,
        CategorySplit? split = null)
        => expense.Update(
            expense.Revision, "typo", Money.FromMinorUnits(minorUnits), split ?? category, on ?? Bought, funding,
            funding == FundingSource.Individual ? payer ?? Alex : null, funding == FundingSource.Individual ? participants ?? [Alex, Bea] : [],
            Alex, Guid.CreateVersion7(), expense.Revisions.First().Request, TestClock.UtcNow, description, merchant: merchant);

    private static decimal[] Shares(Refund refund) => [.. refund.Shares.OrderBy(s => s.PersonId).Select(s => s.Amount)];

    private static List<(string, decimal)> Lines(Refund refund) => [.. refund.CategoryLines.Select(l => (l.Category.Value, l.Amount)).Order()];

    /// <summary>The leftover cents go to the largest fractions, then to the earlier part, and nobody gets more than is left.</summary>
    [Theory]
    [InlineData(100, new long[] { 34, 33, 33 }, new long[] { 34, 33, 33 })]
    [InlineData(1, new long[] { 50, 50 }, new long[] { 1, 0 })]
    [InlineData(5, new long[] { 7, 3 }, new long[] { 4, 1 })]
    [InlineData(10, new long[] { 1, 1, 9 }, new long[] { 1, 1, 8 })]
    [InlineData(2, new long[] { 0, 1, 2 }, new long[] { 0, 1, 1 })]
    [InlineData(999999999999, new long[] { 999999999998, 1 }, new long[] { 999999999998, 1 })]
    public void Compute_AnyTotal_IsExactAndCapped(long total, long[] remaining, long[] expected)
        => ProportionalSplit.Compute(total, remaining).ShouldBe(expected);

    /// <summary>Refunds in parts give back every cent of each person and category, whatever the rounding on the way.</summary>
    [Fact]
    public void RecordRefund_InParts_GivesBackEveryCent()
    {
        var expense = Shared(10001, CategorySplit.Of([Line(ExpenseCategory.Groceries, 6667), Line(ExpenseCategory.Health, 3334)]), Alex, Bea, Cem);

        foreach (var part in new long[] { 1, 3333, 2222, 4445 })
        {
            var refund = Refund(expense, part);
            refund.Shares.Sum(s => s.Amount).ShouldBe(part / 100m);
            refund.CategoryLines.Sum(l => l.Amount).ShouldBe(part / 100m);
        }

        foreach (var share in expense.Shares)
            expense.Refunds.SelectMany(r => r.Shares).Where(s => s.PersonId == share.PersonId).Sum(s => s.Amount).ShouldBe(share.Amount);
        foreach (var line in expense.CategoryLines)
            expense.Refunds.SelectMany(r => r.CategoryLines).Where(l => l.Category == line.Category).Sum(l => l.Amount).ShouldBe(line.Amount);
        Should.Throw<BudgetDomainException>(() => Refund(expense, 1)).Code.ShouldBe(BudgetErrorCodes.RefundTooHigh);
    }

    /// <summary>One cent more than what is left is refused; a voided refund frees its amount again.</summary>
    [Fact]
    public void RecordRefund_AboveWhatIsLeft_IsRefusedUntilAVoid()
    {
        var expense = Shared(10000, ExpenseCategory.Groceries, Alex, Bea);
        var first = Refund(expense, 4000);

        Should.Throw<BudgetDomainException>(() => Refund(expense, 6001)).Code.ShouldBe(BudgetErrorCodes.RefundTooHigh);
        expense.VoidRefund(first.Id, 1, "wrong", Bea, TestClock.UtcNow);

        Shares(Refund(expense, 10000)).ShouldBe([50m, 50m]);
        (first.IsVoided, first.Revision, first.VoidReason, first.VoidedByDisplayName).ShouldBe((true, 2, "wrong", "Bea"));
        Shares(first).ShouldBe([20m, 20m]);
    }

    /// <summary>The user's own amounts per category are kept, and the next refund divides what is left of each.</summary>
    [Fact]
    public void RecordRefund_ChosenCategories_AreKept()
    {
        var expense = Shared(10000, CategorySplit.Of([Line(ExpenseCategory.Groceries, 7000), Line(ExpenseCategory.Health, 3000)]), Alex, Bea);

        Lines(Refund(expense, 2500, [Line(ExpenseCategory.Health, 2500)])).ShouldBe([("Health", 25m)]);
        Lines(Refund(expense, 1500)).ShouldBe([("Groceries", 14m), ("Health", 1m)]);

        Should.Throw<BudgetDomainException>(() => Refund(expense, 401, [Line(ExpenseCategory.Health, 401)])).Code.ShouldBe(BudgetErrorCodes.RefundTooHigh);
        Should.Throw<BudgetDomainException>(() => Refund(expense, 200, [Line(ExpenseCategory.Health, 100)])).Code.ShouldBe(BudgetErrorCodes.LinesDoNotAddUp);
        Should.Throw<BudgetDomainException>(() => Refund(expense, 100, [Line(ExpenseCategory.Transport, 100)]));
        expense.Refunds.Count.ShouldBe(2);
    }

    /// <summary>Only the note and merchant of an expense with a refund can change, and it cannot be voided.</summary>
    [Fact]
    public void Update_WithARefund_AllowsOnlyNoteAndMerchant()
    {
        var expense = Shared(10000, ExpenseCategory.Groceries, Alex, Bea);
        var refund = Refund(expense, 1000);
        var other = BudgetAccount.Create(BudgetAccountId.New(), Envelope.BudgetId, "Other", AccountVisibility.Household, null, TestClock.UtcNow);
        Action[] refused =
        [
            () => Correct(expense, minorUnits: 10001),
            () => Correct(expense, category: ExpenseCategory.Health),
            () => Correct(expense, split: CategorySplit.Of([Line(ExpenseCategory.Groceries, 7000), Line(ExpenseCategory.Health, 3000)])),
            () => Correct(expense, on: Bought.AddDays(-1)),
            () => Correct(expense, payer: Bea),
            () => Correct(expense, participants: [Alex]),
            () => Correct(expense, funding: FundingSource.HouseholdFunds),
            () => expense.Update(
                1, "typo", Money.FromMinorUnits(10000), ExpenseCategory.Groceries, Bought, FundingSource.Individual, Alex, [Alex, Bea],
                Alex, Guid.CreateVersion7(), expense.Revisions.First().Request, TestClock.UtcNow, move: (Envelope, other)),
            () => expense.Void(1, "double", Alex, Guid.CreateVersion7(), expense.Revisions.First().Request, TestClock.UtcNow),
        ];

        foreach (var change in refused)
            Should.Throw<BudgetDomainException>(change).Code.ShouldBe(BudgetErrorCodes.ExpenseHasRefunds);
        Correct(expense, description: "new note", merchant: "Lidl");

        (expense.Description, expense.Merchant, expense.Revision).ShouldBe(("new note", "Lidl", 2));
        expense.VoidRefund(refund.Id, 1, "wrong", Alex, TestClock.UtcNow);
        Correct(expense, minorUnits: 9000);
        expense.Amount.ShouldBe(90m);
    }

    /// <summary>A split expense with a refund can still get another note.</summary>
    [Fact]
    public void Update_SplitExpenseWithARefund_ComparesTheLines()
    {
        var expense = Shared(10000, CategorySplit.Of([Line(ExpenseCategory.Groceries, 7000), Line(ExpenseCategory.Health, 3000)]), Alex, Bea);
        Refund(expense, 1000);

        Correct(expense, split: CategorySplit.Of([Line(ExpenseCategory.Health, 3000), Line(ExpenseCategory.Groceries, 7000)]), description: "note");
        Should.Throw<BudgetDomainException>(() => Correct(
            expense, split: CategorySplit.Of([Line(ExpenseCategory.Health, 3001), Line(ExpenseCategory.Groceries, 6999)]), description: "other"));

        expense.Description.ShouldBe("note");
        Lines(Refund(expense, 9000)).ShouldBe([("Groceries", 63m), ("Health", 27m)]);
    }

    /// <summary>A refund needs an active expense that did not change, a positive amount and a date from the purchase on.</summary>
    [Fact]
    public void RecordRefund_BadInput_IsRefused()
    {
        var expense = Shared(10000, ExpenseCategory.Groceries, Alex, Bea);

        Should.Throw<BudgetDomainException>(() => Refund(expense, 100, receivedOn: Bought.AddDays(-1)));
        Should.Throw<BudgetDomainException>(() => Refund(expense, 0));
        Should.Throw<ConflictException>(() => expense.RecordRefund(
            RefundId.New(), 2, Money.FromMinorUnits(100), Bought, null, null, Alex, Guid.CreateVersion7(), "{}", TestClock.UtcNow));
        expense.Void(1, "double", Alex, Guid.CreateVersion7(), expense.Revisions.First().Request, TestClock.UtcNow);
        Should.Throw<Exception>(() => Refund(expense, 100));

        expense.Refunds.ShouldBeEmpty();
    }

    /// <summary>Voiding twice keeps the first void; another revision is a conflict, and an unknown refund gives nothing.</summary>
    [Fact]
    public void VoidRefund_Repeated_KeepsTheFirst()
    {
        var expense = Shared(10000, ExpenseCategory.Groceries, Alex, Bea);
        var refund = Refund(expense, 100);

        Should.Throw<ConflictException>(() => expense.VoidRefund(refund.Id, 2, "wrong", Alex, TestClock.UtcNow));
        expense.VoidRefund(refund.Id, 1, "wrong", Alex, TestClock.UtcNow);
        expense.VoidRefund(refund.Id, 1, "again", Bea, TestClock.UtcNow);

        (refund.VoidReason, refund.VoidedByDisplayName, refund.Revision).ShouldBe(("wrong", "Alex", 2));
        expense.VoidRefund(RefundId.New(), 1, "wrong", Alex, TestClock.UtcNow).ShouldBeNull();
    }
}
