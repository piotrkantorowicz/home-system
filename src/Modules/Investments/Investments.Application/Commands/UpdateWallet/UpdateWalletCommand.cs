namespace Investments.Application.Commands.UpdateWallet;

using Investments.Application.Queries.GetWallet;
using Shared.Abstractions.Cqrs;

/// <summary>Renames a wallet, changes its visibility and/or corrects its institution and kind. Owner and currency cannot change.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Id">The wallet.</param>
/// <param name="Name">New display name, 1–80 characters.</param>
/// <param name="Visibility"><c>Shared</c> or <c>Private</c>; changing it needs the owner or a managing adult.</param>
/// <param name="Version">The concurrency token the caller last saw; a mismatch is a 409.</param>
/// <param name="Institution">Where it is held; <see langword="null"/> keeps the saved one.</param>
/// <param name="Kind">The account kind; <see langword="null"/> keeps the saved one.</param>
public sealed record UpdateWalletCommand(
    string AuthSubject, Guid Id, string Name, string Visibility, uint Version, string? Institution = null, string? Kind = null)
    : ICommand<WalletDto>;
