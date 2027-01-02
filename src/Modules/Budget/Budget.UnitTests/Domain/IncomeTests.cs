namespace Budget.UnitTests.Domain;

using global::Budget.Domain.Aggregates;
using global::Budget.Domain.Exceptions;
using global::Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>Invariants of the <c>Income</c> aggregate.</summary>
public sealed class IncomeTests
{
    private static readonly PersonRef Alex = new(Guid.Parse("00000000-0000-0000-0000-000000000001"), "Alex");
    private static readonly DateOnly Day = new(2026, 10, 1);

    private static Income Create(
        string source = "Work", string? note = null, AccountVisibility visibility = AccountVisibility.Personal, bool withOwner = true)
        => Income.Create(
            IncomeId.New(), BudgetId.New(), Money.FromMinorUnits(500_000), Day, source, note, visibility,
            withOwner ? Alex.PersonId : null, Alex, Guid.CreateVersion7(), TestClock.UtcNow);

    /// <summary>Creation normalises the text and stores the full state as revision 1.</summary>
    [Fact]
    public void Create_Valid_StoresCreationRevision()
    {
        var income = Create("  Acme   Ltd ", "  ");

        (income.Source, income.Note, income.Amount, income.Revision).ShouldBe(("Acme Ltd", null, 5000m, 1));
        var revision = income.Revisions.Single();
        revision.Operation.ShouldBe("Create");
        revision.Snapshot.ShouldBe(new IncomeSnapshot(5000m, Day, "Acme Ltd", null, false));
    }

    /// <summary>Private income without an owner, or shared income with one, cannot exist.</summary>
    /// <param name="visibility">Who can see it.</param>
    /// <param name="withOwner">Whether an owner is given.</param>
    [Theory]
    [InlineData(AccountVisibility.Personal, false)]
    [InlineData(AccountVisibility.Household, true)]
    public void Create_OwnerDoesNotMatchVisibility_Throws(AccountVisibility visibility, bool withOwner)
        => Should.Throw<BudgetDomainException>(() => Create(visibility: visibility, withOwner: withOwner));

    /// <summary>The source is required and both texts have a limit.</summary>
    /// <param name="sourceLength">Length of the source.</param>
    /// <param name="noteLength">Length of the note.</param>
    [Theory]
    [InlineData(0, 0)]
    [InlineData(81, 0)]
    [InlineData(1, 81)]
    public void Create_InvalidText_Throws(int sourceLength, int noteLength)
        => Should.Throw<BudgetDomainException>(() => Create(new string('a', sourceLength), new string('b', noteLength)));

    /// <summary>A correction changes the values and keeps the earlier state in the history.</summary>
    [Fact]
    public void Update_Valid_AppendsRevision()
    {
        var income = Create();

        income.Update(1, " Typo ", Money.FromMinorUnits(600_000), Day.AddDays(1), "Bonus", "Year", Alex, Guid.CreateVersion7(), TestClock.UtcNow);

        income.Revision.ShouldBe(2);
        income.Revisions.Select(r => r.Snapshot.Amount).ShouldBe([5000m, 6000m]);
        income.Revisions.Last().Reason.ShouldBe("Typo");
        (income.Visibility, income.OwnerPersonId).ShouldBe((AccountVisibility.Personal, Alex.PersonId));
    }

    /// <summary>A change based on an old revision is a conflict and changes nothing.</summary>
    [Fact]
    public void Update_StaleRevision_ThrowsConflict()
    {
        var income = Create();

        Should.Throw<ConflictException>(() =>
            income.Update(2, "Typo", Money.FromMinorUnits(1), Day, "Bonus", null, Alex, Guid.CreateVersion7(), TestClock.UtcNow));

        (income.Amount, income.Revision).ShouldBe((5000m, 1));
    }

    /// <summary>A void keeps the values, and nothing can be changed afterwards.</summary>
    [Fact]
    public void Void_ThenChange_Throws()
    {
        var income = Create();

        income.Void(1, "Duplicate", Alex, Guid.CreateVersion7(), TestClock.UtcNow);

        (income.IsVoided, income.Amount, income.Revision).ShouldBe((true, 5000m, 2));
        income.Revisions.Last().Snapshot.IsVoided.ShouldBeTrue();
        Should.Throw<BudgetDomainException>(() =>
            income.Update(2, "Typo", Money.FromMinorUnits(1), Day, "Bonus", null, Alex, Guid.CreateVersion7(), TestClock.UtcNow));
        Should.Throw<BudgetDomainException>(() => income.Void(2, "Again", Alex, Guid.CreateVersion7(), TestClock.UtcNow));
    }

    /// <summary>A change without a reason is refused.</summary>
    /// <param name="reason">The reason sent.</param>
    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void Void_WithoutReason_Throws(string reason)
        => Should.Throw<BudgetDomainException>(() => Create().Void(1, reason, Alex, Guid.CreateVersion7(), TestClock.UtcNow));

    /// <summary>Spacing does not make a retry a different request; the choice of private or shared does.</summary>
    [Fact]
    public void RequestToCreate_ComparesNormalisedValues()
    {
        var amount = Money.FromMinorUnits(100);
        var request = Income.RequestToCreate(amount, Day, "Acme Ltd", null, AccountVisibility.Personal, Alex.PersonId);

        Income.RequestToCreate(amount, Day, " Acme  Ltd", " ", AccountVisibility.Personal, Alex.PersonId).ShouldBe(request);
        Income.RequestToCreate(amount, Day, "Acme Ltd", null, AccountVisibility.Household, null).ShouldNotBe(request);
    }
}
