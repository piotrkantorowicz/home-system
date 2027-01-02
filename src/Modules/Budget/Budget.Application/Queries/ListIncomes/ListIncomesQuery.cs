namespace Budget.Application.Queries.ListIncomes;

using Shared.Abstractions.Cqrs;

/// <summary>
/// Pages income of one scope, newest first. The scope is required, so private and shared income are never added
/// together: <c>shared</c> (Owner/Adult only), or <c>personal</c> for the caller or a member an adult manages.
/// </summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Scope"><c>shared</c> or <c>personal</c>.</param>
/// <param name="OwnerPersonId">Personal scope only: whose income; defaults to the caller.</param>
/// <param name="From">Earliest date, inclusive.</param>
/// <param name="To">Latest date, inclusive.</param>
/// <param name="IncludeVoided">Also return voided income; it never counts in the total.</param>
/// <param name="Page">1-based page number.</param>
/// <param name="PageSize">Items per page, at most <see cref="MaxPageSize"/>.</param>
public sealed record ListIncomesQuery(
    string AuthSubject,
    string Scope,
    Guid? OwnerPersonId = null,
    DateOnly? From = null,
    DateOnly? To = null,
    bool IncludeVoided = false,
    int Page = 1,
    int PageSize = 20) : IQuery<IncomeListDto>
{
    /// <summary>Largest page.</summary>
    public const int MaxPageSize = 100;
}
