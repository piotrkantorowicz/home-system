namespace DietPlanner.UnitTests.Domain;

using DietPlanner.Domain.Services;

/// <summary>The unit in which the shopping list sums a product.</summary>
public sealed class ShoppingUnitTests
{
    /// <summary>With the density or piece weight known, the amount is given in the kind of unit the product uses.</summary>
    [Theory]
    [InlineData(200, "ml", "g", 206, "g")]
    [InlineData(206, "g", "ml", 200, "ml")]
    [InlineData(2, "piece", "g", 120, "g")]
    [InlineData(150, "g", "piece", 2.5, "piece")]
    [InlineData(1, "piece", "kg", 60, "g")]
    public void ToRow_WhenConvertible_UsesTheKindOfTheDefaultUnit(
        decimal amount, string unit, string defaultUnit, decimal expected, string expectedUnit)
        => ShoppingUnit.ToRow(amount, unit, defaultUnit, 1.03m, 60m).ShouldBe((expected, expectedUnit));

    /// <summary>Without them the amount stays in its own kind; water and 100 g per piece are not assumed.</summary>
    [Theory]
    [InlineData("ml", "g", "ml")]
    [InlineData("g", "ml", "g")]
    [InlineData("piece", "g", "piece")]
    [InlineData("g", "piece", "g")]
    public void ToRow_WhenNotConvertible_KeepsItsOwnKind(string unit, string defaultUnit, string expectedUnit)
        => ShoppingUnit.ToRow(5m, unit, defaultUnit, null, null).ShouldBe((5m, expectedUnit));

    /// <summary>Units of one kind always become one unit, whatever name they were typed with.</summary>
    [Theory]
    [InlineData(1.5, "kg", 1500, "g")]
    [InlineData(2, "l", 2000, "ml")]
    [InlineData(2, "tbsp", 29.574, "ml")]
    [InlineData(3, "szt.", 3, "piece")]
    public void ToRow_WithinOneKind_UsesItsBaseUnit(decimal amount, string unit, decimal expected, string expectedUnit)
        => ShoppingUnit.ToRow(amount, unit, unit, null, null).ShouldBe((expected, expectedUnit));

    /// <summary>When the default unit is out of reach, amounts that convert to grams still meet in one row.</summary>
    [Fact]
    public void ToRow_WhenOnlyGramsAreInReach_UsesGrams()
        => ShoppingUnit.ToRow(100m, "ml", "piece", 1.03m, null).ShouldBe((103m, "g"));

    /// <summary>A unit stored before units were checked is not guessed.</summary>
    [Fact]
    public void ToRow_WithAnUnknownUnit_KeepsIt()
        => ShoppingUnit.ToRow(2m, "szklanka", "g", 1m, 60m).ShouldBe((2m, "szklanka"));
}
