namespace Budget.Application.Queries.ListIncomes;

using Budget.Application.Queries.GetIncome;

/// <summary>A page of income with the exact total of the whole filter.</summary>
/// <param name="Items">This page, newest first.</param>
/// <param name="TotalCount">Income matching the filter, on every page.</param>
/// <param name="Page">1-based page number.</param>
/// <param name="PageSize">Items per page.</param>
/// <param name="TotalAmount">Sum over the whole filter without voided income, decimal string with two decimals.</param>
public sealed record IncomeListDto(IReadOnlyList<IncomeDto> Items, int TotalCount, int Page, int PageSize, string TotalAmount);
