namespace Household.UnitTests.Domain;

using global::Household.Domain.Aggregates;
using global::Household.Domain.ValueObjects;

/// <summary>Which values a save replaces.</summary>
public sealed class UserPreferencesTests
{
    private static readonly DateTime Now = new(2026, 9, 12, 10, 0, 0, DateTimeKind.Utc);
    private static readonly PreferenceChanges Nothing = new(null, null, null, null, null, null, null, null);

    /// <summary>A field that is not sent keeps its value.</summary>
    [Fact]
    public void Apply_WithSomeFields_KeepsTheOthers()
    {
        var preferences = Chosen(Nothing with { Theme = "dark", ThinSpaceThousands = true });

        preferences.Apply(Nothing with { Palette = "ocean" }, fillOnly: false, Now);

        preferences.Theme.ShouldBe("dark");
        preferences.Palette.ShouldBe("ocean");
        preferences.ThinSpaceThousands.ShouldBe(true);
    }

    /// <summary>A save that only fills leaves every chosen value, <see langword="false"/> included.</summary>
    [Fact]
    public void Apply_WhenFillOnly_WritesOnlyWhatWasNotChosen()
    {
        var preferences = Chosen(Nothing with { Theme = "dark", ThinSpaceThousands = false });

        preferences.Apply(Nothing with { Theme = "light", Language = "pl", ThinSpaceThousands = true }, fillOnly: true, Now);

        preferences.Theme.ShouldBe("dark");
        preferences.Language.ShouldBe("pl");
        preferences.ThinSpaceThousands.ShouldBe(false);
    }

    private static UserPreferences Chosen(PreferenceChanges changes)
    {
        var preferences = UserPreferences.Create(new UserPreferencesId("auth|someone"), Now);
        preferences.Apply(changes, fillOnly: false, Now);
        return preferences;
    }
}
