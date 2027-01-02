namespace Budget.UnitTests.Domain;

using System.Globalization;
using global::Budget.Domain.Aggregates;
using global::Budget.Domain.Exceptions;
using global::Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>#1440 — the dates of a recurring expense and the decisions about them. "Now" is 2 October 2026.</summary>
public sealed class RecurringExpenseTests
{
    private static readonly PersonRef Alex = new(Guid.Parse("00000000-0000-0000-0000-000000000001"), "Alex");
    private static readonly DateOnly Today = new(2026, 10, 2);

    private static DateOnly D(string date) => DateOnly.ParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static BudgetAccount Envelope(BudgetId? budget = null, AccountVisibility visibility = AccountVisibility.Household)
        => BudgetAccount.Create(
            BudgetAccountId.New(), budget ?? BudgetId.New(), "Everyday", visibility,
            visibility == AccountVisibility.Personal ? Alex.PersonId : null, TestClock.UtcNow);

    private static RecurringExpenseTerms Terms(long minorUnits = 5000)
        => new(Money.FromMinorUnits(minorUnits), ExpenseCategory.Health, FundingSource.HouseholdFunds, null, [], " Gym ", null);

    private static RecurringExpense Create(
        string startsOn, RecurrenceInterval interval = RecurrenceInterval.Month, string? endsOn = null, BudgetAccount? account = null)
        => RecurringExpense.Create(
            RecurringExpenseId.New(), account ?? Envelope(), Terms(), interval, D(startsOn), endsOn is null ? null : D(endsOn), Alex,
            Guid.CreateVersion7(), "{}", TestClock.UtcNow);

    private static string[] Undecided(RecurringExpense recurring, string until)
        => [.. recurring.Undecided(D(until)).Select(d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture))];

    /// <summary>Every date is counted from the first one, so a short month does not shorten the later ones.</summary>
    [Fact]
    public void Undecided_EveryMonthFromTheThirtyFirst_FallsBackOnlyInShortMonths()
        => Undecided(Create("2026-01-31"), "2026-05-31").ShouldBe(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31"]);

    /// <summary>A quarter and a year count in months as well, also from 29 February.</summary>
    [Fact]
    public void Undecided_QuarterAndYear_CountFromTheFirstDate()
    {
        Undecided(Create("2025-11-30", RecurrenceInterval.Quarter), "2026-09-01").ShouldBe(["2025-11-30", "2026-02-28", "2026-05-30", "2026-08-30"]);
        Undecided(Create("2028-02-29", RecurrenceInterval.Year), "2032-03-01")
            .ShouldBe(["2028-02-29", "2029-02-28", "2030-02-28", "2031-02-28", "2032-02-29"]);
    }

    /// <summary>The last date itself still falls due; nothing falls due before the first one.</summary>
    [Fact]
    public void Undecided_StaysBetweenFirstAndLastDate()
    {
        var recurring = Create("2026-08-10", endsOn: "2026-10-10");

        Undecided(recurring, "2027-12-31").ShouldBe(["2026-08-10", "2026-09-10", "2026-10-10"]);
        Undecided(recurring, "2026-08-09").ShouldBeEmpty();
    }

    /// <summary>The first date can be a year back, with a day for time zones, and not more.</summary>
    [Fact]
    public void Create_ChecksItsDatesAndEnvelope()
    {
        Create("2025-10-01").StartsOn.ShouldBe(D("2025-10-01"));
        Should.Throw<BudgetDomainException>(() => Create("2025-09-30"));
        Should.Throw<BudgetDomainException>(() => Create("2026-10-02", endsOn: "2026-10-01"));

        var archived = Envelope();
        archived.Archive(archived.Revision);
        Should.Throw<BudgetDomainException>(() => Create("2026-10-02", account: archived)).Message.ShouldBe(Expense.ArchivedEnvelopeMessage);
    }

    /// <summary>A pause keeps what was due, today included; resuming skips only what passed in between.</summary>
    [Fact]
    public void PauseAndResume_SkipOnlyTheDatesOfThePause()
    {
        var recurring = Create("2026-08-02");

        recurring.Pause(1, Today, TestClock.UtcNow);
        Undecided(recurring, "2027-02-28").ShouldBe(["2026-08-02", "2026-09-02", "2026-10-02"]);
        Should.Throw<BudgetDomainException>(() => recurring.Confirm(D("2026-11-02"), ExpenseId.New(), Alex, TestClock.UtcNow));

        recurring.Resume(2, D("2027-01-02"), Alex, TestClock.UtcNow.AddMonths(3));

        Undecided(recurring, "2027-02-28").ShouldBe(["2026-08-02", "2026-09-02", "2026-10-02", "2027-01-02", "2027-02-02"]);
        recurring.Entries.Select(e => (e.DueOn, e.Status)).ShouldBe(
            [(D("2026-11-02"), RecurringEntryStatus.Skipped), (D("2026-12-02"), RecurringEntryStatus.Skipped)]);
        recurring.Revision.ShouldBe(3);
    }

    /// <summary>The dates of a pause stay skipped when the schedule was ended meanwhile and goes on later.</summary>
    [Fact]
    public void Resume_AfterAnEnd_SkipsThePauseForGood()
    {
        var recurring = Create("2026-08-02");
        recurring.Pause(1, Today, TestClock.UtcNow);
        recurring.End(2, D("2026-10-15"));

        recurring.Resume(3, D("2027-01-02"), Alex, TestClock.UtcNow.AddMonths(3));
        recurring.Update(4, Terms(), endsOn: null, move: null);

        Undecided(recurring, "2027-01-31").ShouldBe(["2026-08-02", "2026-09-02", "2026-10-02", "2027-01-02"]);
    }

    /// <summary>An edit cannot put the last date before the first one, but keeps one that ending set there.</summary>
    [Fact]
    public void Update_LastDateBeforeTheFirst_IsRefusedUnlessItWasThere()
    {
        var recurring = Create("2026-08-02");

        Should.Throw<BudgetDomainException>(() => recurring.Update(1, Terms(), D("2026-08-01"), move: null));
        recurring.End(1, D("2026-08-01"));
        recurring.Update(2, Terms(6000), D("2026-08-01"), move: null);

        recurring.Amount.ShouldBe(60m);
    }

    /// <summary>An entry decided before the pause is not written a second time.</summary>
    [Fact]
    public void Resume_KeepsWhatWasDecidedAhead()
    {
        var recurring = Create("2026-10-05");
        recurring.Confirm(D("2026-11-05"), ExpenseId.New(), Alex, TestClock.UtcNow);
        recurring.Pause(1, Today, TestClock.UtcNow);

        recurring.Resume(2, D("2026-12-02"), Alex, TestClock.UtcNow.AddMonths(2));

        recurring.Entries.Select(e => (e.DueOn, e.Status)).ShouldBe(
            [(D("2026-11-05"), RecurringEntryStatus.Confirmed), (D("2026-10-05"), RecurringEntryStatus.Skipped)]);
    }

    /// <summary>A pause in the wrong state, with a made-up date or from an old revision is refused.</summary>
    [Fact]
    public void PauseAndResume_RefuseTheWrongStateDateAndRevision()
    {
        var recurring = Create("2026-10-02");

        Should.Throw<BudgetDomainException>(() => recurring.Resume(1, Today, Alex, TestClock.UtcNow));
        Should.Throw<BudgetDomainException>(() => recurring.Pause(1, Today.AddDays(2), TestClock.UtcNow));
        Should.Throw<BudgetDomainException>(() => recurring.Pause(1, Today.AddDays(-2), TestClock.UtcNow));
        Should.Throw<ConflictException>(() => recurring.Pause(2, Today, TestClock.UtcNow));
        recurring.Pause(1, Today.AddDays(1), TestClock.UtcNow);
        Should.Throw<BudgetDomainException>(() => recurring.Pause(2, Today, TestClock.UtcNow));
    }

    /// <summary>Ending keeps the older undecided entries.</summary>
    [Fact]
    public void End_LeavesOlderEntriesDue()
    {
        var recurring = Create("2026-08-02");

        Should.Throw<ConflictException>(() => recurring.End(2, Today));
        recurring.End(1, D("2026-09-15"));

        Undecided(recurring, "2026-12-31").ShouldBe(["2026-08-02", "2026-09-02"]);
        Should.Throw<BudgetDomainException>(() => recurring.Skip(D("2026-10-02"), Alex, TestClock.UtcNow));
    }

    /// <summary>One date gets one decision; only skipping twice is harmless.</summary>
    [Fact]
    public void Decisions_AreFinal()
    {
        var recurring = Create("2026-08-02");
        recurring.Confirm(D("2026-08-02"), ExpenseId.New(), Alex, TestClock.UtcNow);
        recurring.Skip(D("2026-09-02"), Alex, TestClock.UtcNow);

        recurring.Skip(D("2026-09-02"), Alex, TestClock.UtcNow);
        Should.Throw<ConflictException>(() => recurring.Skip(D("2026-08-02"), Alex, TestClock.UtcNow));
        Should.Throw<ConflictException>(() => recurring.Confirm(D("2026-08-02"), ExpenseId.New(), Alex, TestClock.UtcNow));
        Should.Throw<ConflictException>(() => recurring.Confirm(D("2026-09-02"), ExpenseId.New(), Alex, TestClock.UtcNow));

        recurring.Entries.Count.ShouldBe(2);
        Undecided(recurring, "2026-10-31").ShouldBe(["2026-10-02"]);
    }

    /// <summary>Only dates of the schedule can be decided.</summary>
    /// <param name="dueOn">A date that is not on it.</param>
    [Theory]
    [InlineData("2026-07-31")] // before the first date
    [InlineData("2026-09-29")]
    [InlineData("2026-10-31")] // off the quarter
    [InlineData("0001-01-31")]
    [InlineData("9999-12-31")]
    public void Confirm_OffTheSchedule_IsRefused(string dueOn)
    {
        var recurring = Create("2026-08-31", RecurrenceInterval.Quarter);

        Should.Throw<BudgetDomainException>(() => recurring.Confirm(D(dueOn), ExpenseId.New(), Alex, TestClock.UtcNow));
        recurring.Confirm(D("2026-11-30"), ExpenseId.New(), Alex, TestClock.UtcNow);
    }

    /// <summary>An edit replaces what is proposed and moves only between envelopes that the same people see.</summary>
    [Fact]
    public void Update_ReplacesTermsAndMovesLikeAnExpense()
    {
        var from = Envelope();
        var recurring = Create("2026-08-02", account: from);
        var to = Envelope(from.BudgetId);

        Should.Throw<ConflictException>(() => recurring.Update(2, Terms(), null, null));
        Should.Throw<BudgetDomainException>(() => recurring.Update(1, Terms(), null, (from, Envelope(from.BudgetId, AccountVisibility.Personal))));
        recurring.Update(1, Terms(7500), D("2026-12-31"), (from, to));

        (recurring.Amount, recurring.EndsOn, recurring.BudgetAccountId, recurring.Revision).ShouldBe((75m, D("2026-12-31"), to.Id, 2));
        recurring.Description.ShouldBe("Gym");
    }
}
