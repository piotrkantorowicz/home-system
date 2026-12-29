namespace Household.Application.Common;

/// <summary>The account that a message to a person goes to.</summary>
/// <param name="AuthSubject">The account's subject claim.</param>
/// <param name="Language">The language the message is written in.</param>
internal sealed record MessageRecipient(string AuthSubject, string Language);
