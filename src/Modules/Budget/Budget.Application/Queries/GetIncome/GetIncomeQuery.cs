namespace Budget.Application.Queries.GetIncome;

using Shared.Abstractions.Cqrs;

/// <summary>Reads one income the caller may see, with its history; not-found when missing or invisible.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Id">The income.</param>
public sealed record GetIncomeQuery(string AuthSubject, Guid Id) : IQuery<IncomeDto>;
