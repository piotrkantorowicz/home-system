namespace Budget.Application.Queries.GetMonthlyPlan;

using Shared.Abstractions.Cqrs;

/// <summary>
/// The plan of one month and scope next to what was spent. A month without a plan is answered too: nothing is
/// planned, and the spending is there.
/// </summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Month"><c>YYYY-MM</c>.</param>
/// <param name="Scope"><c>shared</c> or <c>personal</c>.</param>
/// <param name="OwnerPersonId">Personal scope only: whose plan; defaults to the caller.</param>
public sealed record GetMonthlyPlanQuery(string AuthSubject, string Month, string Scope, Guid? OwnerPersonId = null) : IQuery<MonthlyPlanDto>;
