namespace DietPlanner.UnitTests.Domain;

using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.ValueObjects;

/// <summary>Unit tests for when <c>UserProfile</c> counts its target weight as reached.</summary>
public sealed class UserProfileTargetWeightTests
{
    private static readonly Guid PersonId = Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb");
    private static readonly DateOnly Today = TestClock.Today;
    private static readonly DateOnly Yesterday = TestClock.Today.AddDays(-1);

    /// <summary>Reaching or crossing the target counts from either side.</summary>
    [Theory]
    [InlineData(72, 70)]
    [InlineData(72, 69)]
    [InlineData(66, 70)]
    [InlineData(66, 71)]
    public void TryMark_WhenTargetReachedOrCrossed_RecordsTheTime(int before, int after)
    {
        var profile = Profile(70m);

        profile.TryMarkTargetWeightReached(Today, after, Entry(Yesterday, before), TestClock.UtcNow).ShouldBeTrue();

        profile.TargetWeightReachedAt.ShouldBe(TestClock.UtcNow);
    }

    /// <summary>Staying on one side of the target, or leaving it from exactly on it, does not count.</summary>
    [Theory]
    [InlineData(75, 71)]
    [InlineData(65, 69)]
    [InlineData(70, 70)]
    [InlineData(70, 69)]
    public void TryMark_WhenTargetNotReached_DoesNothing(int before, int after)
    {
        var profile = Profile(70m);

        profile.TryMarkTargetWeightReached(Today, after, Entry(Yesterday, before), TestClock.UtcNow).ShouldBeFalse();

        profile.TargetWeightReachedAt.ShouldBeNull();
    }

    /// <summary>The first entry has no weight to move from.</summary>
    [Fact]
    public void TryMark_WithoutEarlierEntry_DoesNothing()
        => Profile(70m).TryMarkTargetWeightReached(Today, 69m, null, TestClock.UtcNow).ShouldBeFalse();

    /// <summary>A backfilled day older than the newest entry does not count.</summary>
    [Fact]
    public void TryMark_WhenNewerEntryExists_DoesNothing()
        => Profile(70m).TryMarkTargetWeightReached(Yesterday, 69m, Entry(Today, 72m), TestClock.UtcNow).ShouldBeFalse();

    /// <summary>Without a target there is nothing to reach.</summary>
    [Fact]
    public void TryMark_WithoutTarget_DoesNothing()
        => Profile(null).TryMarkTargetWeightReached(Today, 69m, Entry(Yesterday, 72m), TestClock.UtcNow).ShouldBeFalse();

    /// <summary>Saving the same target keeps it reached, so it does not count twice.</summary>
    [Fact]
    public void TryMark_WhenSameTargetSavedAgain_StaysReached()
    {
        var profile = Profile(70m);
        profile.TryMarkTargetWeightReached(Today, 69m, Entry(Yesterday, 72m), TestClock.UtcNow);

        SetTarget(profile, 70.00m);

        profile.TargetWeightReachedAt.ShouldBe(TestClock.UtcNow);
        profile.TryMarkTargetWeightReached(Today, 69m, Entry(Yesterday, 72m), TestClock.UtcNow).ShouldBeFalse();
    }

    /// <summary>A different target can be reached again.</summary>
    [Fact]
    public void TryMark_AfterTargetChanges_CountsAgain()
    {
        var profile = Profile(70m);
        profile.TryMarkTargetWeightReached(Today, 69m, Entry(Yesterday, 72m), TestClock.UtcNow);

        SetTarget(profile, 68m);

        profile.TargetWeightReachedAt.ShouldBeNull();
        profile.TryMarkTargetWeightReached(Today, 67m, Entry(Yesterday, 69m), TestClock.UtcNow).ShouldBeTrue();
    }

    private static UserProfile Profile(decimal? targetWeightKg)
        => UserProfile.Create(UserProfileId.New(), PersonId, null, null, null, null, targetWeightKg, null, TestClock.UtcNow);

    private static WeightEntry Entry(DateOnly date, decimal weightKg)
        => WeightEntry.Create(WeightEntryId.New(), PersonId, date, weightKg, TestClock.UtcNow);

    private static void SetTarget(UserProfile profile, decimal targetWeightKg)
        => profile.Update(null, null, null, null, targetWeightKg, null, TestClock.UtcNow);
}
