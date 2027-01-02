namespace Budget.Application.Commands.CopyPreviousMonthPlan;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Fills in what a month's plan leaves empty with the amounts of the month before. What is set stays, and archived
/// categories are left out, so repeating it is harmless.
/// </summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Month">The month to fill, <c>YYYY-MM</c>.</param>
/// <param name="Scope"><c>shared</c> or <c>personal</c>, as in the monthly summary.</param>
/// <param name="OwnerPersonId">With the personal scope, a managed member; <see langword="null"/> for the caller.</param>
public sealed record CopyPreviousMonthPlanCommand(string AuthSubject, string Month, string Scope, Guid? OwnerPersonId)
    : ICommand<MonthlyPlanResult>;
