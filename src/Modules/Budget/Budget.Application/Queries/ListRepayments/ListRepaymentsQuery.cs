namespace Budget.Application.Queries.ListRepayments;

using Shared.Abstractions.Core.Pagination;
using Shared.Abstractions.Cqrs;

/// <summary>Pages through recorded repayments, newest payment date first (voided ones included, marked). Owner/Adult only; page size capped at <see cref="MaxPageSize"/>.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Page">1-based page number.</param>
/// <param name="PageSize">Items per page.</param>
/// <param name="RepaymentId">Only this one; all when <see langword="null"/>.</param>
public sealed record ListRepaymentsQuery(string AuthSubject, int Page = 1, int PageSize = 20, Guid? RepaymentId = null) : IQuery<PagedList<RepaymentDto>>
{
    /// <summary>The largest page; bigger requests are clamped to it.</summary>
    public const int MaxPageSize = 100;
}
