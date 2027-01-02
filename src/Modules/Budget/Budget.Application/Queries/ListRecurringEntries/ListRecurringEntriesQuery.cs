namespace Budget.Application.Queries.ListRecurringEntries;

using Shared.Abstractions.Cqrs;

/// <summary>The entries of one month, and the undecided ones of the months before it.</summary>
/// <param name="AuthSubject">Caller's auth subject.</param>
/// <param name="Scope"><c>shared</c> or <c>personal</c>.</param>
/// <param name="OwnerPersonId">Personal scope only: whose envelopes; the caller when left out.</param>
/// <param name="Month">The month, <c>YYYY-MM</c>; at most a year ahead.</param>
public sealed record ListRecurringEntriesQuery(string AuthSubject, string? Scope, Guid? OwnerPersonId, string? Month)
    : IQuery<IReadOnlyList<RecurringEntryDto>>
{
    /// <summary>How many months after the current one can be read, so that an endless schedule gives a bounded list.</summary>
    public const int MaxMonthsAhead = 12;
}
