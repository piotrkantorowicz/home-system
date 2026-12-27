namespace Budget.Application.Commands.CopyPreviousMonthLimits;

using Budget.Application.Queries.ListLimits;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Gives every active envelope of one scope that has no limit for the month the limit it had the month
/// before. Existing limits stay as they are, and unspent money is not added. Returns only the limits it
/// added, so repeating it is harmless.
/// </summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Month">The month to fill, <c>YYYY-MM</c>.</param>
/// <param name="Scope"><c>shared</c> or <c>personal</c>, as in the monthly summary.</param>
/// <param name="OwnerPersonId">With the personal scope, a managed member; <see langword="null"/> for the caller.</param>
public sealed record CopyPreviousMonthLimitsCommand(string AuthSubject, string Month, string Scope, Guid? OwnerPersonId)
    : ICommand<IReadOnlyList<MonthlyLimitDto>>;
