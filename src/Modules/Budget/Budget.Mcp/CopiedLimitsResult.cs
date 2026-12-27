namespace Budget.Mcp;

using Budget.Application.Queries.ListLimits;

/// <summary>What <c>copy_previous_limits</c> added.</summary>
/// <param name="CopiedCount">How many limits were copied; zero when nothing was missing or there was nothing to copy.</param>
/// <param name="Limits">Only the limits this call added, as <c>list_limits</c> shows them.</param>
internal sealed record CopiedLimitsResult(int CopiedCount, IReadOnlyList<MonthlyLimitDto> Limits);
