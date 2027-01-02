namespace Budget.Application.Queries.ListExpenses;

using Shared.Abstractions.Cqrs;

/// <summary>
/// Pages through visible expenses, newest purchase first. Filters narrow only what the caller may
/// already see; the duplicate hint is this query with exact <paramref name="Amount"/>,
/// <paramref name="Categories"/>, a ±2-day window and <paramref name="ExcludeId"/>.
/// </summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Page">1-based page number.</param>
/// <param name="PageSize">Items per page, capped at <see cref="MaxPageSize"/>.</param>
/// <param name="AccountId">Only this envelope.</param>
/// <param name="Categories">Only expenses with at least one of these category codes, in any line.</param>
/// <param name="Amount">Only this exact amount (decimal string).</param>
/// <param name="From">Earliest purchase date, inclusive.</param>
/// <param name="To">Latest purchase date, inclusive.</param>
/// <param name="ExcludeId">Leave this expense out (the one being corrected).</param>
/// <param name="Search">Case-insensitive text matched against the description, or an exact amount with a decimal point or comma; applied after visibility and before paging.</param>
/// <param name="Scope">
/// <c>Shared</c> or <c>Personal</c>, as in the monthly summary, so both give the same totals; omitted means
/// every visible envelope.
/// </param>
/// <param name="OwnerPersonId">Personal scope only: whose envelopes; defaults to the caller.</param>
/// <param name="IncludeVoided">Also return voided expenses; by default only active ones, so they never count as duplicates.</param>
public sealed record ListExpensesQuery(
    string AuthSubject,
    int Page = 1,
    int PageSize = 20,
    Guid? AccountId = null,
    IReadOnlyList<string>? Categories = null,
    string? Amount = null,
    DateOnly? From = null,
    DateOnly? To = null,
    Guid? ExcludeId = null,
    bool IncludeVoided = false,
    string? Search = null,
    string? Scope = null,
    Guid? OwnerPersonId = null) : IQuery<ExpenseListDto>
{
    /// <summary>The largest page; bigger requests are clamped to it.</summary>
    public const int MaxPageSize = 100;
}
