namespace Budget.Application.Queries.GetMonthlyPlan;

/// <summary>A month's plan for one scope, with exact server totals. Going over it blocks nothing.</summary>
/// <param name="Month"><c>YYYY-MM</c>.</param>
/// <param name="Scope"><c>Shared</c> or <c>Personal</c>.</param>
/// <param name="Currency">The budget's currency.</param>
/// <param name="Revision">Revision of the saved plan, for the next change; <see langword="null"/> when the month has none.</param>
/// <param name="ExpectedIncome">Income expected in this scope, or <see langword="null"/>.</param>
/// <param name="ExpectedContributions">Shared plan only: expected contributions of the adults as one sum, or <see langword="null"/>.</param>
/// <param name="ToSharedCosts">Personal plan only: set aside for shared costs, or <see langword="null"/>.</param>
/// <param name="MoneyIn">Expected income plus expected contributions.</param>
/// <param name="Planned">Sum of the planned categories.</param>
/// <param name="ToAssign">Money in minus what is set aside for shared costs minus planned; negative when more is planned than comes in.</param>
/// <param name="Income">Income received so far, the same number as in the monthly summary.</param>
/// <param name="Actual">Spending after refunds, the same number as in the monthly summary, unplanned categories included.</param>
/// <param name="Left">Planned minus actual.</param>
/// <param name="Categories">Every category that is planned or has spending, in no promised order.</param>
public sealed record MonthlyPlanDto(
    string Month,
    string Scope,
    string Currency,
    int? Revision,
    string? ExpectedIncome,
    string? ExpectedContributions,
    string? ToSharedCosts,
    string MoneyIn,
    string Planned,
    string ToAssign,
    string Income,
    string Actual,
    string Left,
    IReadOnlyList<PlanCategoryDto> Categories);
