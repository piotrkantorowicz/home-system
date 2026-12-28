namespace DietPlanner.Application.Commands.UpdateSnack;

using DietPlanner.Application.Commands.OverrideMealEntry;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Replaces every field of a snack; it stays eaten.
/// </summary>
/// <param name="Id">Identifier of the snack.</param>
/// <param name="PersonId">Person identifier of the caller.</param>
/// <param name="Date">Calendar day the products were eaten.</param>
/// <param name="MealSlotId">Slot of the eating person's meal schedule.</param>
/// <param name="Products">Products eaten, in the order to keep; at least one.</param>
/// <param name="Notes">Optional free-text note.</param>
/// <param name="MealTime">Optional time overriding the slot's default.</param>
/// <param name="AuthSubject">Auth subject of the caller; resolves their household.</param>
public sealed record UpdateSnackCommand(
    Guid Id,
    Guid PersonId,
    DateOnly Date,
    Guid MealSlotId,
    IReadOnlyList<ActualProductInput> Products,
    string? Notes,
    TimeOnly? MealTime,
    string AuthSubject) : ICommand;
