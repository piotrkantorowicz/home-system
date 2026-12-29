namespace DietPlanner.Application.Commands.RecordSnack;

using DietPlanner.Application.Commands.OverrideMealEntry;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Records products eaten without a planned meal and returns the new entry's id.
/// </summary>
/// <param name="PersonId">Person identifier of the caller.</param>
/// <param name="Date">Calendar day the products were eaten.</param>
/// <param name="MealSlotId">Slot of the eating person's meal schedule.</param>
/// <param name="Products">Products eaten, in the order to keep; at least one.</param>
/// <param name="Notes">Optional free-text note.</param>
/// <param name="MealTime">Optional time overriding the slot's default.</param>
/// <param name="AuthSubject">Auth subject of the caller; resolves their household.</param>
/// <param name="ForPersonId">Person who ate it; the caller when <see langword="null"/>.</param>
/// <param name="OperationKey">Optional idempotency key: a retry with the same key and fields returns the original id instead of recording again; the same key with different fields is a conflict.</param>
public sealed record RecordSnackCommand(
    Guid PersonId,
    DateOnly Date,
    Guid MealSlotId,
    IReadOnlyList<ActualProductInput> Products,
    string? Notes,
    TimeOnly? MealTime,
    string AuthSubject,
    Guid? ForPersonId = null,
    string? OperationKey = null) : ICommand<Guid>;
