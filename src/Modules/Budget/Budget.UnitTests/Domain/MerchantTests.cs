namespace Budget.UnitTests.Domain;

using global::Budget.Domain.ValueObjects;

/// <summary>#1438 — the merchant of an expense, as shown and as compared.</summary>
public sealed class MerchantTests
{
    /// <summary>Spaces are collapsed, blank means none, and the spelling stays.</summary>
    /// <param name="sent">What was typed.</param>
    /// <param name="expected">What is stored.</param>
    [Theory]
    [InlineData("  Café   Nero ", "Café Nero")]
    [InlineData("  ", null)]
    [InlineData(null, null)]
    public void TryNormalize_Valid_CollapsesSpaces(string? sent, string? expected)
    {
        Merchant.TryNormalize(sent, out var name).ShouldBeTrue();
        name.ShouldBe(expected);
    }

    /// <summary>A name that is too long or has control characters is refused.</summary>
    [Fact]
    public void TryNormalize_LongOrControlCharacters_IsRefused()
    {
        Merchant.TryNormalize(new string('a', 80), out _).ShouldBeTrue();
        Merchant.TryNormalize(new string('a', 81), out _).ShouldBeFalse();
        Merchant.TryNormalize("Shop\u0000", out _).ShouldBeFalse();
    }

    /// <summary>Two spellings of a shop have one key, without the card number.</summary>
    [Fact]
    public void KeyOf_Spellings_AreEqual()
    {
        Merchant.KeyOf(" lidl  polska").ShouldBe("LIDL POLSKA");
        Merchant.KeyOf("Lidl Polska nr karty 4246xx******1234").ShouldBe("LIDL POLSKA");
        Merchant.KeyOf("****1234").ShouldBeNull();
    }
}
