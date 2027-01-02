namespace Budget.UnitTests.Application.StatementImports;

using global::Budget.Application.StatementImports;
using global::Budget.Domain.Aggregates;
using global::Budget.Domain.ValueObjects;

/// <summary>#673 — the merchant a category rule is learned for (§5.1).</summary>
public sealed class StatementMerchantKeyTests
{
    private static StatementTransaction Row(string counterparty, string title)
        => new(1, "00 1140", new(2026, 10, 20), new(2026, 10, 19), null, -10m, "PLN", false, counterparty, title, null, "PRZELEW", true);

    /// <summary>The counterparty wins; without one, the title up to its first slash; case and spacing are normalised.</summary>
    [Fact]
    public void MerchantKey_UsesCounterpartyElseTitleBeforeSlash()
    {
        StatementText.MerchantKey(Row("  Zakład  Wodociągów ", "Faktura 12/2026")).ShouldBe("ZAKŁAD WODOCIĄGÓW");
        StatementText.MerchantKey(Row("", "Kaufland 6663      /GLIWICE")).ShouldBe("KAUFLAND 6663");
        StatementText.MerchantKey(Row("", "/ONLY A CITY")).ShouldBeNull();
    }

    /// <summary>A key sent back on import normalises to itself and never exceeds the column.</summary>
    [Fact]
    public void MerchantKey_IsIdempotentAndBounded()
    {
        Merchant.KeyOf("KAUFLAND 6663").ShouldBe("KAUFLAND 6663");
        Merchant.KeyOf(new string('a', 150))!.Length.ShouldBe(CategoryRule.MaxMerchantKeyLength);
        Merchant.KeyOf("   ").ShouldBeNull();
    }

    /// <summary>The name shown on the expense follows the same rule in the bank's spelling, without a card number, and fits the field.</summary>
    [Fact]
    public void MerchantName_KeepsTheSpelling()
    {
        StatementText.MerchantName(Row("  Zakład  Wodociągów ", "Faktura")).ShouldBe("Zakład Wodociągów");
        StatementText.MerchantName(Row("", "Kaufland 6663   /GLIWICE")).ShouldBe("Kaufland 6663");
        StatementText.MerchantName(Row("", "Lidl Nr karty 4246xx******1234")).ShouldBe("Lidl");
        StatementText.MerchantName(Row(new string('a', 100), "")).ShouldBe(new string('a', 80));
        StatementText.MerchantName(Row("", "/ONLY A CITY")).ShouldBeNull();
    }
}
