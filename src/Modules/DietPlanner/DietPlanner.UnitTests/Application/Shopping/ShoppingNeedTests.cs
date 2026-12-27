namespace DietPlanner.UnitTests.Application.Shopping;

using DietPlanner.Application.Shopping;

/// <summary>How a tick on the shopping list and the meals already eaten add up.</summary>
public sealed class ShoppingNeedTests
{
    /// <summary>Rounding the eaten and the planned amount apart never reopens a bought row.</summary>
    [Theory]
    [InlineData(33.335, 33.335)]
    [InlineData(66.665, 0.005)]
    [InlineData(0.001, 100.004)]
    public void IsCoveredBy_WhenPartOfABoughtRowIsEaten_StaysTrue(decimal toEat, decimal eaten)
    {
        var before = new ShoppingNeed("Rice", toEat + eaten, 0m);
        var after = new ShoppingNeed("Rice", toEat, eaten);

        after.IsCoveredBy(before.CoveredBy(before.Total)).ShouldBeTrue();
    }

    /// <summary>A tick made after a meal was eaten covers the row it was made on.</summary>
    [Theory]
    [InlineData(50, 100)]
    [InlineData(33.335, 66.665)]
    [InlineData(0.001, 0.004)]
    [InlineData(0.001, 0.015)]
    [InlineData(0.004, 100.005)]
    public void IsCoveredBy_WhenTickedAfterAMealWasEaten_IsTrue(decimal toEat, decimal eaten)
    {
        var need = new ShoppingNeed("Rice", toEat, eaten);

        need.IsCoveredBy(need.CoveredBy(need.Total)).ShouldBeTrue();
        need.IsCoveredBy(need.CoveredBy(need.Total, need.EatenTotal)).ShouldBeTrue();
    }

    /// <summary>A tick that the eaten meals used up leaves nothing for the rest.</summary>
    [Fact]
    public void LeftOf_WhenTheTickIsUsedUp_IsNull()
    {
        var need = new ShoppingNeed("Rice", 0.01m, 100m);

        need.LeftOf(100m).ShouldBeNull();
        need.IsCoveredBy(100m).ShouldBeFalse();
    }
}
