namespace Budget.Application.Commands.RenameAccount;

using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Application.Queries.GetAccount;
using Budget.Domain.Abstractions;
using Shared.Abstractions.Cqrs;

internal sealed class RenameAccountCommandHandler(
    BudgetAccessService access,
    IBudgetRepository budgets,
    IBudgetAccountRepository accounts,
    IBudgetUnitOfWork unitOfWork,
    IBudgetReadDbContext db) : ICommandHandler<RenameAccountCommand, AccountDto>
{
    public async Task<AccountDto> HandleAsync(RenameAccountCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);
        var account = await accounts.LoadManageableAsync(budgets, caller, command.Id, ct);

        var previousName = account.Name;
        account.Rename(command.Name, command.ExpectedRevision);

        // An envelope that shared its name before this rule existed can still be saved unchanged.
        if (account.Name != previousName)
            await db.EnsureNameIsFreeAsync(caller, account.BudgetId, account.Name, account.Id, ct);

        await unitOfWork.CommitOrThrowConflictAsync(ct);

        return account.ToAccountDto();
    }
}
