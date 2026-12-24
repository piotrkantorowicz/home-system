namespace DietPlanner.UnitTests.Application.Commands;

using DietPlanner.Application.Commands.CreateProduct;
using DietPlanner.Application.Commands.OverrideMealEntry;
using DietPlanner.Application.Commands.UpdateProduct;
using DietPlanner.Domain.Services;

/// <summary>Writes that carry a unit reject the ones <c>UnitConverter</c> would silently read as grams.</summary>
public sealed class UnitValidationTests
{
    /// <summary>An unknown unit of an eaten product is rejected; a Polish name is accepted.</summary>
    [Theory]
    [InlineData("handful", 1)]
    [InlineData("sztuka", 0)]
    public void OverrideMealEntry_ValidatesUnit(string unit, int expected)
    {
        var command = new OverrideMealEntryCommand(
            Guid.CreateVersion7(), Guid.CreateVersion7(), null, [new ActualProductInput(Guid.CreateVersion7(), 1m, unit)], "user-1");

        var errors = new OverrideMealEntryCommandValidator().Validate(command)
            .Where(e => e.PropertyName == "ActualProducts[0].Unit");

        errors.Count().ShouldBe(expected);
    }

    /// <summary>A product cannot be created or updated with an unknown default unit.</summary>
    [Fact]
    public void Product_UnknownDefaultUnit_IsRejected()
    {
        var create = new CreateProductCommand("Banana", null, null, null, null, null, "handful", null, null, null, "user-1");
        var update = new UpdateProductCommand(
            Guid.CreateVersion7(), "Banana", null, null, null, null, null, "handful", null, null, null, "user-1");

        new CreateProductCommandValidator().Validate(create).ShouldContain(e => e.PropertyName == "DefaultUnit");
        new UpdateProductCommandValidator().Validate(update).ShouldContain(e => e.PropertyName == "DefaultUnit");
    }

    /// <summary>A product measured in pieces needs a weight per piece.</summary>
    [Fact]
    public void Product_PieceWithoutWeight_IsRejected()
    {
        var create = new CreateProductCommand("Egg", null, null, null, null, null, "pcs", null, null, null, "user-1");
        var update = new UpdateProductCommand(
            Guid.CreateVersion7(), "Egg", null, null, null, null, null, "piece", null, null, null, "user-1");

        new CreateProductCommandValidator().Validate(create).ShouldHaveSingleItem().PropertyName.ShouldBe("GramPerPiece");
        new UpdateProductCommandValidator().Validate(update).ShouldHaveSingleItem().PropertyName.ShouldBe("GramPerPiece");
    }

    /// <summary>The list the MCP tools describe is the list the server accepts.</summary>
    [Fact]
    public void SupportedUnitList_NamesEveryUnit()
        => UnitConverter.SupportedUnitList.ShouldBe(string.Join(", ", UnitConverter.GetSupportedUnits()));
}
