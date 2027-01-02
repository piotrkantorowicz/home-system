namespace Assistant.Api;

/// <summary>
/// What could be read from a receipt photo. A field that is missing on the receipt, unreadable or not valid is null.
/// Nothing is recorded: the user checks the values in the expense form.
/// </summary>
/// <param name="Total">The amount paid in the budget's currency, e.g. <c>42.50</c>.</param>
/// <param name="OccurredOn">The purchase date.</param>
/// <param name="Merchant">The shop's name, at most 80 characters.</param>
/// <param name="Category">Code of one of the household's active categories.</param>
/// <param name="ForeignCurrency">Set when the receipt is in another currency than the budget, which is why <paramref name="Total"/> is null.</param>
public sealed record ReceiptResponse(string? Total, DateOnly? OccurredOn, string? Merchant, string? Category, string? ForeignCurrency);
