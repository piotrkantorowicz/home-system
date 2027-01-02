namespace Assistant.Api;

/// <summary>The model's answer about a receipt, as <see cref="ReceiptReader"/>'s output schema describes it. Not checked yet.</summary>
/// <param name="Total">The amount paid.</param>
/// <param name="Currency">ISO code of the receipt's currency.</param>
/// <param name="OccurredOn">The purchase date.</param>
/// <param name="Merchant">The shop's name.</param>
/// <param name="Category">A category code.</param>
internal sealed record ReceiptAnswer(string? Total, string? Currency, string? OccurredOn, string? Merchant, string? Category);
