namespace Budget.Application.Queries.GetMonthlyPlan;

/// <summary>One category that is planned, has spending, or both.</summary>
/// <param name="Category">Category code.</param>
/// <param name="Planned"><see langword="null"/> means not planned; <c>"0.00"</c> means nothing is planned.</param>
/// <param name="Actual">Spending after refunds, the same number as in the monthly summary; can be below zero.</param>
/// <param name="Left">Planned minus actual, negative when over the plan; <see langword="null"/> when not planned.</param>
public sealed record PlanCategoryDto(string Category, string? Planned, string Actual, string? Left);
