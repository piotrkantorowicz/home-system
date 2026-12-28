namespace Investments.Application.Commands.DeleteWallet;

using Investments.Application.Common;
using Investments.Application.Persistence;
using Investments.Domain.Abstractions;
using Investments.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class DeleteWalletCommandHandler(
    InvestmentsAccessService access,
    IWalletRepository wallets,
    IInvestmentsUnitOfWork unitOfWork,
    IInvestmentsReadDbContext db) : ICommandHandler<DeleteWalletCommand>
{
    /// <summary>The <c>code</c> of the 422 for a wallet that has something recorded.</summary>
    private const string NotEmptyCode = "investments.wallet_not_empty";

    public async Task HandleAsync(DeleteWalletCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);
        var wallet = await wallets.LoadAccessibleAsync(caller, command.Id, ct);
        if (!caller.CanChangeVisibility(wallet.OwnerPersonId))
            throw new ForbiddenException("Only the wallet's owner, or an adult managing them, can delete it.");
        if (await db.BalanceSnapshots.AnyAsync(s => s.WalletId == wallet.Id, ct)
            || await db.Contributions.AnyAsync(c => c.WalletId == wallet.Id, ct))
        {
            throw new InvestmentsDomainException("A wallet with balances, deposits or withdrawals can't be deleted. Archive it instead.")
            {
                Code = NotEmptyCode,
            };
        }

        // An entry recorded since the check is refused by the foreign key, which is a conflict.
        wallets.Remove(wallet);
        await unitOfWork.CommitOrThrowConflictAsync(ct);
    }
}
