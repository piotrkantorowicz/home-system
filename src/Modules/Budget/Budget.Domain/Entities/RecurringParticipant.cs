namespace Budget.Domain.Entities;

using Budget.Domain.ValueObjects;

/// <summary>Somebody who shares the cost of every entry of a recurring expense.</summary>
public sealed class RecurringParticipant
{
    private RecurringParticipant() { }

    internal RecurringParticipant(RecurringExpenseId recurringExpenseId, PersonRef person)
    {
        RecurringExpenseId = recurringExpenseId;
        PersonId = person.PersonId;
        PersonDisplayName = person.DisplayName;
    }

    /// <summary>The owning recurring expense.</summary>
    public RecurringExpenseId RecurringExpenseId { get; private set; } = default!;

    /// <summary>Who shares the cost.</summary>
    public Guid PersonId { get; private set; }

    /// <summary>Name snapshot, shown when the person has left.</summary>
    public string PersonDisplayName { get; private set; } = default!;

    internal void Rename(string displayName) => PersonDisplayName = displayName;
}
