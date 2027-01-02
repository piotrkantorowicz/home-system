namespace Budget.Domain.Aggregates;

using global::Budget.Domain.Entities;
using global::Budget.Domain.Exceptions;
using global::Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// An expense that comes back every month, quarter or year. Its dates are calculated; only decisions are stored,
/// and nothing counts as spending before somebody confirms it. Design: <c>docs/design/budget/planning.md</c> §6.
/// </summary>
public sealed class RecurringExpense : AggregateRoot<RecurringExpenseId>
{
    private readonly List<RecurringParticipant> _participants = [];
    private readonly List<RecurringEntry> _entries = [];

    private RecurringExpense() { }

    /// <summary>Adds a recurring expense.</summary>
    /// <param name="id">Identifier for the new record.</param>
    /// <param name="account">The envelope; must accept new entries (not archived).</param>
    /// <param name="terms">What each entry proposes.</param>
    /// <param name="interval">How often it falls due.</param>
    /// <param name="startsOn">The first date; every later one is counted from it.</param>
    /// <param name="endsOn">The last possible date, or <see langword="null"/> for no end.</param>
    /// <param name="addedBy">Who adds it.</param>
    /// <param name="clientRequestId">Idempotency key of the submission.</param>
    /// <param name="request">The normalised submission, to recognise a retry.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="BudgetDomainException">The envelope is archived, the terms are invalid, or the dates are not allowed.</exception>
    public static RecurringExpense Create(
        RecurringExpenseId id, BudgetAccount account, RecurringExpenseTerms terms, RecurrenceInterval interval, DateOnly startsOn, DateOnly? endsOn,
        PersonRef addedBy, Guid clientRequestId, string request, DateTime now)
    {
        if (account.IsArchived)
            throw new BudgetDomainException(Expense.ArchivedEnvelopeMessage);
        // One day of slack, because the user's own date can be behind UTC.
        if (startsOn < DateOnly.FromDateTime(now).AddDays(-1).AddYears(-1))
            throw new BudgetDomainException("The first date can be at most one year in the past.");
        if (endsOn < startsOn)
            throw new BudgetDomainException("The last date cannot be before the first one.");

        var recurring = new RecurringExpense
        {
            Id = id,
            BudgetId = account.BudgetId,
            BudgetAccountId = account.Id,
            Interval = interval,
            StartsOn = startsOn,
            EndsOn = endsOn,
            AddedByPersonId = addedBy.PersonId,
            AddedByDisplayName = addedBy.DisplayName,
            ClientRequestId = clientRequestId,
            Request = request,
            CreatedAt = now,
            Revision = 1,
        };
        recurring.Apply(terms);
        return recurring;
    }

    /// <summary>Changes what every undecided entry proposes. The interval and the first date never change.</summary>
    /// <param name="expectedRevision">The revision the caller saw.</param>
    /// <param name="terms">The new values.</param>
    /// <param name="endsOn">The last possible date, or <see langword="null"/> for no end.</param>
    /// <param name="move">The current and new envelope when it moves; see <see cref="Expense.EnsureCanMove"/>.</param>
    /// <exception cref="ConflictException">It changed since <paramref name="expectedRevision"/>.</exception>
    /// <exception cref="BudgetDomainException">The terms or the last date are invalid, or the move is not allowed.</exception>
    public void Update(int expectedRevision, RecurringExpenseTerms terms, DateOnly? endsOn, (BudgetAccount From, BudgetAccount To)? move)
    {
        EnsureRevision(expectedRevision);
        // An end before the first date is how a schedule is called off, so an edit may keep it.
        if (endsOn != EndsOn && endsOn < StartsOn)
            throw new BudgetDomainException("The last date cannot be before the first one.");
        if (move is var (from, to))
            Expense.EnsureCanMove(from, to);

        Apply(terms);
        EndsOn = endsOn;
        BudgetAccountId = move?.To.Id ?? BudgetAccountId;
        Revision++;
    }

    /// <summary>Stops new entries. Those due up to <paramref name="today"/> stay.</summary>
    /// <param name="expectedRevision">The revision the caller saw.</param>
    /// <param name="today">The user's own date.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="ConflictException">It changed since <paramref name="expectedRevision"/>.</exception>
    /// <exception cref="BudgetDomainException">It is paused already, or <paramref name="today"/> is not today anywhere.</exception>
    public void Pause(int expectedRevision, DateOnly today, DateTime now)
    {
        EnsureRevision(expectedRevision);
        EnsureToday(today, now);
        if (PausedOn is not null)
            throw new BudgetDomainException("This recurring expense is already paused.");

        PausedOn = today;
        Revision++;
    }

    /// <summary>Lets entries fall due again. Dates that passed during the pause are stored as skipped.</summary>
    /// <param name="expectedRevision">The revision the caller saw.</param>
    /// <param name="today">The user's own date; an entry of today falls due.</param>
    /// <param name="actor">Who resumes it.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="ConflictException">It changed since <paramref name="expectedRevision"/>.</exception>
    /// <exception cref="BudgetDomainException">It is not paused, or <paramref name="today"/> is not today anywhere.</exception>
    public void Resume(int expectedRevision, DateOnly today, PersonRef actor, DateTime now)
    {
        EnsureRevision(expectedRevision);
        EnsureToday(today, now);
        if (PausedOn is not { } pausedOn)
            throw new BudgetDomainException("This recurring expense is not paused.");

        PausedOn = null;
        // Also after the last date, which an edit can take away again.
        for (var dueOn = StartsOn; dueOn < today; dueOn = Next(dueOn))
        {
            if (dueOn > pausedOn && FindDecision(dueOn) is null)
                _entries.Add(new RecurringEntry(Id, dueOn, expenseId: null, actor, now));
        }

        Revision++;
    }

    /// <summary>Sets the last possible date. Undecided entries up to it stay, later ones disappear.</summary>
    /// <param name="expectedRevision">The revision the caller saw.</param>
    /// <param name="endsOn">The last date; before the first one it leaves no entry at all.</param>
    /// <exception cref="ConflictException">It changed since <paramref name="expectedRevision"/>.</exception>
    public void End(int expectedRevision, DateOnly endsOn)
    {
        EnsureRevision(expectedRevision);
        EndsOn = endsOn;
        Revision++;
    }

    /// <summary>Stores that the entry became <paramref name="expenseId"/>.</summary>
    /// <param name="dueOn">The scheduled date; it can be in the future.</param>
    /// <param name="expenseId">The expense, recorded in the same transaction.</param>
    /// <param name="actor">Who confirms it.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="ConflictException">The entry is decided already.</exception>
    /// <exception cref="BudgetDomainException">There is no entry on this date.</exception>
    public void Confirm(DateOnly dueOn, ExpenseId expenseId, PersonRef actor, DateTime now)
    {
        EnsureEntry(dueOn);
        if (FindDecision(dueOn) is not null)
            throw AlreadyDecided();

        _entries.Add(new RecurringEntry(Id, dueOn, expenseId, actor, now));
    }

    /// <summary>Leaves the entry out. Doing it again changes nothing.</summary>
    /// <param name="dueOn">The scheduled date.</param>
    /// <param name="actor">Who skips it.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="ConflictException">The entry was confirmed already.</exception>
    /// <exception cref="BudgetDomainException">There is no entry on this date.</exception>
    public void Skip(DateOnly dueOn, PersonRef actor, DateTime now)
    {
        // Looked up first: a repeat stays a repeat when the schedule was paused or ended since.
        if (FindDecision(dueOn) is { } decided)
        {
            if (decided.Status == RecurringEntryStatus.Skipped)
                return;
            throw AlreadyDecided();
        }

        EnsureEntry(dueOn);
        _entries.Add(new RecurringEntry(Id, dueOn, expenseId: null, actor, now));
    }

    /// <summary>The stored decision about a date, if there is one.</summary>
    /// <param name="dueOn">The scheduled date.</param>
    public RecurringEntry? FindDecision(DateOnly dueOn) => _entries.Find(e => e.DueOn == dueOn);

    /// <summary>The dates up to <paramref name="until"/> that nobody decided yet, oldest first.</summary>
    /// <param name="until">The last date to look at.</param>
    public IEnumerable<DateOnly> Undecided(DateOnly until)
    {
        var decided = _entries.Select(e => e.DueOn).ToHashSet();
        for (var dueOn = StartsOn; dueOn <= until && IsOpen(dueOn); dueOn = Next(dueOn))
        {
            if (!decided.Contains(dueOn))
                yield return dueOn;
        }
    }

    // Counted from the first date, so 31 January gives 28 February and then 31 March.
    private DateOnly Next(DateOnly dueOn) => StartsOn.AddMonths(MonthsBetween(StartsOn, dueOn) + (int)Interval);

    private bool IsOpen(DateOnly dueOn) => (EndsOn is not { } last || dueOn <= last) && (PausedOn is not { } paused || dueOn <= paused);

    private void EnsureEntry(DateOnly dueOn)
    {
        var months = MonthsBetween(StartsOn, dueOn);
        if (months < 0 || months % (int)Interval != 0 || StartsOn.AddMonths(months) != dueOn || !IsOpen(dueOn))
            throw new BudgetDomainException("This recurring expense has no entry on this date.");
    }

    private static int MonthsBetween(DateOnly from, DateOnly to) => ((to.Year - from.Year) * 12) + to.Month - from.Month;

    private static ConflictException AlreadyDecided() => new("This entry was confirmed or skipped already. Reload and try again.");

    private void EnsureRevision(int expectedRevision)
    {
        if (Revision != expectedRevision)
            throw new ConflictException("This recurring expense was changed by someone else. Reload and try again.");
    }

    // The client says which day it is for the user. No time zone is more than a day away from UTC.
    private static void EnsureToday(DateOnly today, DateTime now)
    {
        if (Math.Abs(today.DayNumber - DateOnly.FromDateTime(now).DayNumber) > 1)
            throw new BudgetDomainException("The date sent as today is wrong. Check the date on this device.");
    }

    private void Apply(RecurringExpenseTerms terms)
    {
        Expense.ValidateFunding(terms.Funding, terms.PaidBy, terms.Participants);
        var description = Expense.NormalizeDescription(terms.Description);
        var merchant = Expense.NormalizeMerchant(terms.Merchant);

        Amount = terms.Amount.Amount;
        Category = terms.Category;
        Description = description;
        Merchant = merchant;
        FundingSource = terms.Funding;
        PaidByPersonId = terms.PaidBy?.PersonId;
        PaidByDisplayName = terms.PaidBy?.DisplayName;

        // In place, so that EF never deletes and inserts the same key.
        _participants.RemoveAll(p => terms.Participants.All(t => t.PersonId != p.PersonId));
        foreach (var person in terms.Participants)
        {
            if (_participants.Find(p => p.PersonId == person.PersonId) is { } existing)
                existing.Rename(person.DisplayName);
            else
                _participants.Add(new RecurringParticipant(Id, person));
        }
    }

    /// <summary>The budget it belongs to.</summary>
    public BudgetId BudgetId { get; private set; } = default!;

    /// <summary>The envelope; who sees this record follows from it.</summary>
    public BudgetAccountId BudgetAccountId { get; private set; } = default!;

    /// <summary>Proposed amount, two decimals.</summary>
    public decimal Amount { get; private set; }

    /// <summary>Proposed category.</summary>
    public ExpenseCategoryCode Category { get; private set; } = default!;

    /// <summary>Optional short note.</summary>
    public string? Description { get; private set; }

    /// <summary>Optional merchant as shown.</summary>
    public string? Merchant { get; private set; }

    /// <summary>Proposed funding source.</summary>
    public FundingSource FundingSource { get; private set; }

    /// <summary>Whose money pays; <see langword="null"/> for household funds.</summary>
    public Guid? PaidByPersonId { get; private set; }

    /// <summary>Name snapshot of the payer.</summary>
    public string? PaidByDisplayName { get; private set; }

    /// <summary>How often it falls due.</summary>
    public RecurrenceInterval Interval { get; private set; }

    /// <summary>The first date.</summary>
    public DateOnly StartsOn { get; private set; }

    /// <summary>The last possible date, or <see langword="null"/> for no end.</summary>
    public DateOnly? EndsOn { get; private set; }

    /// <summary>The user's date when it was paused; <see langword="null"/> while it runs.</summary>
    public DateOnly? PausedOn { get; private set; }

    /// <summary>Who added it.</summary>
    public Guid AddedByPersonId { get; private set; }

    /// <summary>Name snapshot of who added it.</summary>
    public string AddedByDisplayName { get; private set; } = default!;

    /// <summary>Idempotency key of the submission that added it.</summary>
    public Guid ClientRequestId { get; private set; }

    /// <summary>The normalised submission that added it.</summary>
    public string Request { get; private set; } = default!;

    /// <summary>When it was added, UTC.</summary>
    public DateTime CreatedAt { get; private set; }

    /// <summary>Grows with every change of the record; a decision about an entry does not change it.</summary>
    public int Revision { get; private set; }

    /// <summary>PostgreSQL's <c>xmin</c>, the optimistic concurrency token.</summary>
    public uint Version { get; }

    /// <summary>Who shares the cost of each entry.</summary>
    public IReadOnlyCollection<RecurringParticipant> Participants => _participants.AsReadOnly();

    /// <summary>The decisions made so far.</summary>
    public IReadOnlyCollection<RecurringEntry> Entries => _entries.AsReadOnly();
}
