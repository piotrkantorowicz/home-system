namespace Budget.Application.Commands.SaveMonthlyPlan;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Saves the whole plan of one month and scope. What is left out is not planned, also when it was before. A first
/// save sends no revision; a later one needs the revision the caller saw.
/// </summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Month"><c>YYYY-MM</c>.</param>
/// <param name="Scope"><c>shared</c> or <c>personal</c>, as in the monthly summary.</param>
/// <param name="OwnerPersonId">With the personal scope, a managed member; <see langword="null"/> for the caller.</param>
/// <param name="ExpectedRevision">The saved plan's revision; <see langword="null"/> when the month has none.</param>
/// <param name="ExpectedIncome">Income expected in this scope.</param>
/// <param name="ExpectedContributions">Shared plan only: what the adults are expected to pay in, as one sum.</param>
/// <param name="ToSharedCosts">Personal plan only: what is set aside for shared costs.</param>
/// <param name="Categories">The planned categories, each at most once.</param>
public sealed record SaveMonthlyPlanCommand(
    string AuthSubject,
    string Month,
    string Scope,
    Guid? OwnerPersonId,
    int? ExpectedRevision,
    string? ExpectedIncome,
    string? ExpectedContributions,
    string? ToSharedCosts,
    IReadOnlyList<PlanCategoryInput> Categories) : ICommand<MonthlyPlanResult>;
