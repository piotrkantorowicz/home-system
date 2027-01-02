namespace Budget.Api;

using System.Text.Json.Serialization;
using Budget.Application.Common;

/// <summary>Body of <c>PUT /api/budget/plans/{month}</c>: the whole plan. What is left out is not planned.</summary>
/// <param name="Scope"><c>shared</c> or <c>personal</c>, as in the monthly summary.</param>
/// <param name="Categories">The planned categories, each at most once; an empty list plans none.</param>
/// <param name="OwnerPersonId">With the personal scope, a managed member; omit for the caller's own plan.</param>
/// <param name="ExpectedRevision">Revision of the saved plan; omit when the month has none.</param>
/// <param name="ExpectedIncome">Income expected in this scope, a decimal string with at most two decimals.</param>
/// <param name="ExpectedContributions">Shared plan only: what the adults are expected to pay in, as one sum.</param>
/// <param name="ToSharedCosts">Personal plan only: what is set aside for shared costs.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record SavePlanRequest(
    string Scope,
    IReadOnlyList<PlanCategoryInput> Categories,
    Guid? OwnerPersonId = null,
    int? ExpectedRevision = null,
    string? ExpectedIncome = null,
    string? ExpectedContributions = null,
    string? ToSharedCosts = null);
