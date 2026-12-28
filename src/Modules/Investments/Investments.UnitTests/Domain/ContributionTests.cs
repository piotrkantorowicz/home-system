namespace Investments.UnitTests.Domain;

using Investments.Domain.Aggregates;
using Investments.Domain.Exceptions;
using Investments.Domain.ValueObjects;

/// <summary>Invariants of the <c>Contribution</c> aggregate.</summary>
public sealed class ContributionTests
{
    private static readonly DateOnly Today = new(2026, 10, 2);

    private static Wallet NewWallet() => Wallet.Create(
        WalletId.New(), Guid.CreateVersion7(), Guid.CreateVersion7(), "Anna", "XTB",
        WalletInstitution.XTB, WalletKind.Brokerage, WalletCurrency.PLN, WalletVisibility.Shared, TestClock.Now);

    private static Money Amount(string text) => Money.TryParse(text, out var money) ? money : throw new ArgumentException(text);

    private static Contribution Record(
        Wallet wallet, DateOnly date, string amount = "100", string? note = null,
        ContributionDirection direction = ContributionDirection.Deposit)
        => Contribution.Record(
            ContributionId.New(), wallet, date, direction, Amount(amount), note, Guid.CreateVersion7(), "Anna", Guid.CreateVersion7(), Today, TestClock.Now);

    /// <summary>A recorded contribution copies the wallet's household and trims the note.</summary>
    [Fact]
    public void Record_Valid_CopiesWalletAndTrimsNote()
    {
        var wallet = NewWallet();

        var contribution = Record(wallet, Today, "500.5", "  monthly top-up ", ContributionDirection.Withdrawal);

        contribution.WalletId.ShouldBe(wallet.Id);
        contribution.HouseholdId.ShouldBe(wallet.HouseholdId);
        contribution.Direction.ShouldBe(ContributionDirection.Withdrawal);
        contribution.Amount.ShouldBe(500.50m);
        contribution.Note.ShouldBe("monthly top-up");
    }

    /// <summary>A zero amount is rejected.</summary>
    [Fact]
    public void Record_Zero_Throws()
        => Should.Throw<InvestmentsDomainException>(() => Record(NewWallet(), Today, "0"));

    /// <summary>A date after today is rejected.</summary>
    [Fact]
    public void Record_FutureDate_Throws()
        => Should.Throw<InvestmentsDomainException>(() => Record(NewWallet(), Today.AddDays(1)));

    /// <summary>A date before NBP's first table is rejected; the first table date itself is fine.</summary>
    [Fact]
    public void Record_BeforeEarliestDate_Throws()
    {
        Should.Throw<InvestmentsDomainException>(() => Record(NewWallet(), BalanceSnapshot.EarliestAsOf.AddDays(-1)));
        Record(NewWallet(), BalanceSnapshot.EarliestAsOf).Date.ShouldBe(BalanceSnapshot.EarliestAsOf);
    }

    /// <summary>An archived wallet takes no new contributions.</summary>
    [Fact]
    public void Record_ArchivedWallet_Throws()
    {
        var wallet = NewWallet();
        wallet.Archive(Today);

        Should.Throw<InvestmentsDomainException>(() => Record(wallet, Today));
    }

    /// <summary>A note over the cap is rejected.</summary>
    [Fact]
    public void Record_NoteTooLong_Throws()
        => Should.Throw<InvestmentsDomainException>(() => Record(NewWallet(), Today, note: new string('x', Contribution.MaxNoteLength + 1)));

    /// <summary>A correction replaces all four fields and keeps who recorded the entry and when.</summary>
    [Fact]
    public void Correct_Valid_ReplacesTheFields()
    {
        var contribution = Record(NewWallet(), Today, "100", "first");

        contribution.Correct(Today.AddDays(-3), ContributionDirection.Withdrawal, Amount("20.5"), " second ", Today);

        contribution.Date.ShouldBe(Today.AddDays(-3));
        contribution.Direction.ShouldBe(ContributionDirection.Withdrawal);
        contribution.Amount.ShouldBe(20.50m);
        contribution.Note.ShouldBe("second");
        contribution.RecordedByName.ShouldBe("Anna");
        contribution.RecordedAt.ShouldBe(TestClock.Now);
    }

    /// <summary>A null note keeps the saved one; an empty one clears it.</summary>
    [Fact]
    public void Correct_Note_NullKeepsAndEmptyClears()
    {
        var contribution = Record(NewWallet(), Today, note: "keep");

        contribution.Correct(Today, ContributionDirection.Deposit, Amount("1"), null, Today);
        contribution.Note.ShouldBe("keep");
        contribution.Correct(Today, ContributionDirection.Deposit, Amount("1"), "", Today);
        contribution.Note.ShouldBeNull();
    }

    /// <summary>A correction keeps the amount, date and note rules of a new entry.</summary>
    [Fact]
    public void Correct_BreakingARule_Throws()
    {
        var contribution = Record(NewWallet(), Today);
        void Correct(DateOnly date, string amount, string? note = null)
            => contribution.Correct(date, ContributionDirection.Deposit, Amount(amount), note, Today);

        Should.Throw<InvestmentsDomainException>(() => Correct(Today, "0"));
        Should.Throw<InvestmentsDomainException>(() => Correct(Today.AddDays(1), "1"));
        Should.Throw<InvestmentsDomainException>(() => Correct(BalanceSnapshot.EarliestAsOf.AddDays(-1), "1"));
        Should.Throw<InvestmentsDomainException>(() => Correct(Today, "1", new string('x', Contribution.MaxNoteLength + 1)));
        contribution.Amount.ShouldBe(100m);
    }

    /// <summary>A retry is recognised by what was first sent, however often the entry was corrected since.</summary>
    [Fact]
    public void MatchesRequest_AfterCorrections_MatchesTheFirstSubmissionOnly()
    {
        var wallet = NewWallet();
        var contribution = Record(wallet, Today, "100", "a|b");

        contribution.Correct(Today, ContributionDirection.Deposit, Amount("200"), null, Today);
        contribution.Correct(Today, ContributionDirection.Deposit, Amount("300"), null, Today);

        contribution.MatchesRequest(wallet.Id, Today, ContributionDirection.Deposit, Amount("100.00"), " a|b ").ShouldBeTrue();
        contribution.MatchesRequest(wallet.Id, Today, ContributionDirection.Deposit, Amount("300"), "a|b").ShouldBeFalse();
        contribution.MatchesRequest(WalletId.New(), Today, ContributionDirection.Deposit, Amount("100"), "a|b").ShouldBeFalse();
    }

    /// <summary>What was first submitted is kept as a hash: the note a person cleared can't be read back.</summary>
    [Fact]
    public void Correct_KeepsTheFirstSubmissionAsAHash()
    {
        var contribution = Record(NewWallet(), Today, "100", "secret reason");

        contribution.Correct(Today, ContributionDirection.Deposit, Amount("100"), "", Today);

        var kept = contribution.SubmittedHash.ShouldNotBeNull();
        kept.Length.ShouldBe(64);
        kept.ShouldAllBe(c => char.IsAsciiHexDigit(c));
        kept.ShouldNotContain("secret");
    }
}
