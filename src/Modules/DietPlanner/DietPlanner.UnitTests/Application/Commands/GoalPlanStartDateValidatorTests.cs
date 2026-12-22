namespace DietPlanner.UnitTests.Application.Commands;

using DietPlanner.Application.Commands.CreateGoal;
using DietPlanner.Application.Commands.UpdateGoal;

/// <summary>The plan start date range enforced by both goal validators.</summary>
public sealed class GoalPlanStartDateValidatorTests
{
    /// <summary>Dates from 2000-01-01 to a year (and a day) ahead are accepted, anything outside is rejected.</summary>
    [Theory]
    [InlineData(null, true)]
    [InlineData("2000-01-01", true)]
    [InlineData("2027-09-13", true)]
    [InlineData("1999-12-31", false)]
    [InlineData("0001-01-01", false)]
    [InlineData("2027-09-14", false)]
    public void Validate_PlanStartDate_AcceptsOnlyTheRange(string? date, bool valid)
    {
        var start = date is null ? (DateOnly?)null : DateOnly.Parse(date, System.Globalization.CultureInfo.InvariantCulture);
        var person = Guid.CreateVersion7();
        var create = new CreateGoalCommandValidator(TestClock.Create())
            .Validate(new CreateGoalCommand(person, null, null, null, null, null, start));
        var update = new UpdateGoalCommandValidator(TestClock.Create())
            .Validate(new UpdateGoalCommand(person, null, null, null, null, null, start));

        create.Any(e => e.PropertyName == "PlanStartDate").ShouldBe(!valid);
        update.Any(e => e.PropertyName == "PlanStartDate").ShouldBe(!valid);
    }
}
