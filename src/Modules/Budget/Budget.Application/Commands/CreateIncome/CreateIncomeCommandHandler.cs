namespace Budget.Application.Commands.CreateIncome;

using Budget.Application.Common;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class CreateIncomeCommandHandler(
    BudgetAccessService access,
    IBudgetRepository budgets,
    IIncomeRepository incomes,
    IBudgetUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<CreateIncomeCommand, IncomeMutationResult>
{
    public async Task<IncomeMutationResult> HandleAsync(CreateIncomeCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);

        // Shape was checked by CreateIncomeCommandValidator before the handler runs.
        if (!Money.TryParsePositive(command.Amount, out var amount))
            throw new InvalidOperationException("Unvalidated amount.");
        var visibility = command.Visibility is null
            ? AccountVisibility.Personal
            : Enum.Parse<AccountVisibility>(command.Visibility.Trim(), ignoreCase: true);

        Guid? owner = visibility == AccountVisibility.Personal ? command.OwnerPersonId ?? caller.PersonId : null;
        if (!caller.CanAccess(visibility, owner))
        {
            throw new ForbiddenException(owner is null
                ? "Only an owner or adult can record shared income."
                : "You can only record income for yourself or a member you manage.");
        }

        var budget = await budgets.GetByHouseholdAsync(caller.HouseholdId, ct)
            ?? throw new NotFoundException("Budget", caller.HouseholdId);

        var request = Income.RequestToCreate(amount, command.ReceivedOn, command.Source, command.Note, visibility, owner);
        if (await incomes.FindReplayAsync(caller, budget.Id, command.ClientRequestId, request, ct) is { } replay)
            return replay;

        var income = Income.Create(
            IncomeId.New(), budget.Id, amount, command.ReceivedOn, command.Source, command.Note, visibility, owner,
            caller.Self, command.ClientRequestId, clock.GetUtcNow().UtcDateTime);
        await incomes.AddAsync(income, ct);
        await unitOfWork.CommitAsync(ct);

        return new IncomeMutationResult(income.Id.Value, income.Revision, Created: true);
    }
}
