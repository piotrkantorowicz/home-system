namespace Investments.Application.Commands.DeleteWallet;

using Shared.Abstractions.Cqrs;

/// <summary>Removes a wallet that never had a balance, deposit or withdrawal, or has none left.</summary>
/// <param name="AuthSubject">Auth subject of the caller; the wallet's owner, or an adult managing them.</param>
/// <param name="Id">The wallet.</param>
public sealed record DeleteWalletCommand(string AuthSubject, Guid Id) : ICommand;
