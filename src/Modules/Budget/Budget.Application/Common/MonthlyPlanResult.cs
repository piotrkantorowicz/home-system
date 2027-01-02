namespace Budget.Application.Common;

/// <summary>A month's plan after a change.</summary>
/// <param name="Month"><c>YYYY-MM</c>.</param>
/// <param name="Revision">The plan's revision, for the next change; <see langword="null"/> when the month still has no plan.</param>
public sealed record MonthlyPlanResult(string Month, int? Revision);
