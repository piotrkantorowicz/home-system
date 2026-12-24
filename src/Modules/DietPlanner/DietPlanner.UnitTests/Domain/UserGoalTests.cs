namespace DietPlanner.UnitTests.Domain;

using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.ValueObjects;

/// <summary>Unit tests for <c>UserGoal</c> domain rules: in-memory only, no infrastructure and no mocks.</summary>
public sealed class UserGoalTests
{
    /// <summary>With valid data: <c>Create</c> creates goal.</summary>
    [Fact]
    public void Create_WithValidData_CreatesGoal()
    {
        var id = UserGoalId.New();

        var goal = UserGoal.Create(id, Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"), TestClock.UtcNow, 2000, 150m, 250m, 70m, 30m);

        goal.Id.ShouldBe(id);
        goal.PersonId.ShouldBe(Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"));
        goal.DailyCalorieTarget.ShouldBe(2000);
        goal.ProteinGrams.ShouldBe(150m);
        goal.CarbsGrams.ShouldBe(250m);
        goal.FatGrams.ShouldBe(70m);
        goal.FiberGrams.ShouldBe(30m);
        goal.UpdatedAt.ShouldBeNull();
    }

    /// <summary>With new values: <c>Update</c> updates goal.</summary>
    [Fact]
    public void Update_WithNewValues_UpdatesGoal()
    {
        var goal = UserGoal.Create(UserGoalId.New(), Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"), TestClock.UtcNow, 2000, 150m, 250m, 70m, 30m);

        goal.Update(1800, 140m, 200m, 60m, 25m, TestClock.UtcNow);

        goal.DailyCalorieTarget.ShouldBe(1800);
        goal.ProteinGrams.ShouldBe(140m);
        goal.CarbsGrams.ShouldBe(200m);
        goal.FatGrams.ShouldBe(60m);
        goal.FiberGrams.ShouldBe(25m);
        goal.UpdatedAt.ShouldNotBeNull();
    }

    /// <summary>With null user id: <c>Create</c> throws argument exception.</summary>
    [Fact]
    public void Create_WithMissingPersonId_ThrowsArgumentException()
    {
        var act = () => UserGoal.Create(UserGoalId.New(), Guid.Empty, TestClock.UtcNow, null, null, null, null, null);

        act.ShouldThrow<ArgumentException>();
    }

    /// <summary>Without a start date: <c>Create</c> starts the plan on the creation date.</summary>
    [Fact]
    public void Create_WithoutPlanStartDate_UsesCreationDate()
    {
        var goal = UserGoal.Create(UserGoalId.New(), Guid.CreateVersion7(), TestClock.UtcNow, null, null, null, null, null);

        goal.PlanStartDate.ShouldBe(DateOnly.FromDateTime(TestClock.UtcNow));
    }

    /// <summary>Start date is replaced when given and kept when omitted.</summary>
    [Fact]
    public void Update_PlanStartDate_ReplacesWhenGivenAndKeepsWhenOmitted()
    {
        var goal = UserGoal.Create(UserGoalId.New(), Guid.CreateVersion7(), TestClock.UtcNow, null, null, null, null, null);

        goal.Update(null, null, null, null, null, TestClock.UtcNow, planStartDate: new DateOnly(2026, 1, 5));
        goal.Update(1800, null, null, null, null, TestClock.UtcNow);

        goal.PlanStartDate.ShouldBe(new DateOnly(2026, 1, 5));
    }
}
