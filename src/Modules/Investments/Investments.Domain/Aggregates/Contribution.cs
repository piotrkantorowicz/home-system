namespace Investments.Domain.Aggregates;

using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Investments.Domain.Exceptions;
using Investments.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// Money put into or taken out of a wallet on one date, in the wallet's currency. Their net sum is
/// the capital invested, which the wallet's balance is compared against. Several per date are allowed.
/// </summary>
public sealed class Contribution : AggregateRoot<ContributionId>
{
    /// <summary>Maximum length of a note.</summary>
    public const int MaxNoteLength = BalanceSnapshot.MaxNoteLength;

    private Contribution() { }

    /// <summary>Records a deposit or withdrawal.</summary>
    /// <param name="id">Identifier for the new contribution.</param>
    /// <param name="wallet">The wallet; must not be archived.</param>
    /// <param name="date">When the money moved; from <see cref="BalanceSnapshot.EarliestAsOf"/> up to <paramref name="today"/>.</param>
    /// <param name="direction">Into or out of the wallet.</param>
    /// <param name="amount">The amount in the wallet's currency; greater than zero.</param>
    /// <param name="note">Optional note, trimmed, at most 200 characters.</param>
    /// <param name="recordedByPersonId">Who recorded it.</param>
    /// <param name="recordedByName">Their display name at the time (kept as a snapshot).</param>
    /// <param name="clientRequestId">Idempotency key of the submission.</param>
    /// <param name="today">The household's current date.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="InvestmentsDomainException">The wallet is archived, the amount is zero, the date is out of range, or the note is too long.</exception>
    public static Contribution Record(
        ContributionId id,
        Wallet wallet,
        DateOnly date,
        ContributionDirection direction,
        Money amount,
        string? note,
        Guid recordedByPersonId,
        string recordedByName,
        Guid clientRequestId,
        DateOnly today,
        DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(id);
        ArgumentNullException.ThrowIfNull(wallet);
        ArgumentException.ThrowIfNullOrWhiteSpace(recordedByName);

        if (wallet.IsArchived)
            throw new InvestmentsDomainException("An archived wallet takes no new deposits or withdrawals. Restore it first.");
        var normalized = NormalizeNote(note);
        EnsureValid(date, amount, normalized, today);

        return new Contribution
        {
            Id = id,
            WalletId = wallet.Id,
            HouseholdId = wallet.HouseholdId,
            Date = date,
            Direction = direction,
            Amount = amount.Amount,
            Note = normalized,
            RecordedByPersonId = recordedByPersonId,
            RecordedByName = recordedByName.Length > Wallet.MaxOwnerNameLength ? recordedByName[..Wallet.MaxOwnerNameLength] : recordedByName,
            ClientRequestId = clientRequestId,
            RecordedAt = now,
        };
    }

    /// <summary>Corrects the entry; allowed on archived wallets too. Who recorded it and when stay.</summary>
    /// <param name="date">When the money moved; from <see cref="BalanceSnapshot.EarliestAsOf"/> up to <paramref name="today"/>.</param>
    /// <param name="direction">Into or out of the wallet.</param>
    /// <param name="amount">The amount in the wallet's currency; greater than zero.</param>
    /// <param name="note"><c>null</c> keeps the saved note; an empty or blank one clears it.</param>
    /// <param name="today">The household's current date.</param>
    /// <exception cref="InvestmentsDomainException">The amount is zero, the date is out of range, or the note is too long.</exception>
    public void Correct(DateOnly date, ContributionDirection direction, Money amount, string? note, DateOnly today)
    {
        var normalized = note is null ? Note : NormalizeNote(note);
        EnsureValid(date, amount, normalized, today);
        if (Date == date && Direction == direction && Amount == amount.Amount && Note == normalized)
            return;

        // Kept from the first correction on, so that a late retry of the request is still recognised.
        SubmittedHash ??= Fingerprint(Date, Direction, Amount, Note);
        Date = date;
        Direction = direction;
        Amount = amount.Amount;
        Note = normalized;
    }

    /// <summary>Whether a retry carrying these fields is the same submission as the one that recorded this entry.</summary>
    /// <param name="walletId">The wallet.</param>
    /// <param name="date">When the money moved.</param>
    /// <param name="direction">Into or out of the wallet.</param>
    /// <param name="amount">The amount.</param>
    /// <param name="note">The note, trimmed before it is compared.</param>
    public bool MatchesRequest(WalletId walletId, DateOnly date, ContributionDirection direction, Money amount, string? note)
        => WalletId == walletId
           && (SubmittedHash ?? Fingerprint(Date, Direction, Amount, Note))
               == Fingerprint(date, direction, amount.Amount, NormalizeNote(note));

    // A hash, so that a note the person corrected or cleared is not kept. The note is last in what is
    // hashed, so a separator inside it cannot be mistaken for one between fields.
    private static string Fingerprint(DateOnly date, ContributionDirection direction, decimal amount, string? note)
        => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(
            string.Create(CultureInfo.InvariantCulture, $"{date:O}|{direction}|{amount:F2}|{note}"))));

    private static void EnsureValid(DateOnly date, Money amount, string? note, DateOnly today)
    {
        if (amount.MinorUnits == 0)
            throw new InvestmentsDomainException("A deposit or withdrawal must be greater than zero.");
        if (date > today)
            throw new InvestmentsDomainException("A deposit or withdrawal can't be recorded for a future date.");
        if (date < BalanceSnapshot.EarliestAsOf)
            throw new InvestmentsDomainException($"A deposit or withdrawal can't be recorded before {BalanceSnapshot.EarliestAsOf:yyyy-MM-dd}.");
        if (note?.Length > MaxNoteLength)
            throw new InvestmentsDomainException($"A note must be at most {MaxNoteLength} characters.");
    }

    private static string? NormalizeNote(string? note)
    {
        var trimmed = note?.Trim();
        return string.IsNullOrEmpty(trimmed) ? null : trimmed;
    }

    /// <summary>The wallet the money moved into or out of.</summary>
    public WalletId WalletId { get; private set; } = default!;

    /// <summary>The wallet's household (denormalised; a composite FK keeps it consistent).</summary>
    public Guid HouseholdId { get; private set; }

    /// <summary>When the money moved.</summary>
    public DateOnly Date { get; private set; }

    /// <summary>Into or out of the wallet.</summary>
    public ContributionDirection Direction { get; private set; }

    /// <summary>The amount in the wallet's currency, two decimals, always positive.</summary>
    public decimal Amount { get; private set; }

    /// <summary>Optional note.</summary>
    public string? Note { get; private set; }

    /// <summary>Who recorded it.</summary>
    public Guid RecordedByPersonId { get; private set; }

    /// <summary>Their display name when they recorded it.</summary>
    public string RecordedByName { get; private set; } = default!;

    /// <summary>Idempotency key of the creating submission; <see langword="null"/> on entries older than the key.</summary>
    public Guid? ClientRequestId { get; private set; }

    /// <summary>
    /// SHA-256 of what the creating request sent, kept from the first correction on; <see langword="null"/> while the
    /// entry is as it was recorded.
    /// </summary>
    public string? SubmittedHash { get; private set; }

    /// <summary>When it was recorded, UTC.</summary>
    public DateTimeOffset RecordedAt { get; private set; }

    /// <summary>
    /// Concurrency token mapped to PostgreSQL's <c>xmin</c> (see <c>ContributionConfiguration</c>); never set by domain
    /// logic. Clients send it back on a correction so a stale one is a conflict.
    /// </summary>
    public uint Version { get; }
}
