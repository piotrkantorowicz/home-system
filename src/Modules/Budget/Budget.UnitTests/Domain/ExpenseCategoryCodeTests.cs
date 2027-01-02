namespace Budget.UnitTests.Domain;

using global::Budget.Domain.ValueObjects;

/// <summary>Category codes, and the frozen numbers that old expense history stores.</summary>
public sealed class ExpenseCategoryCodeTests
{
    /// <summary>History written before codes holds only the number, so no number may ever mean another category.</summary>
    [Fact]
    public void ExpenseCategory_Numbers_AreFrozen()
        => Enum.GetValues<ExpenseCategory>().Select(c => $"{(int)c}={c}").ShouldBe(
            ["0=Groceries", "1=Housing", "2=Utilities", "3=Transport", "4=Health", "5=Leisure", "6=Education", "7=Other"]);

    /// <summary>Every built-in category has an entry with names, an icon and a colour that exist.</summary>
    [Fact]
    public void BuiltInCategories_All_CoverTheEnumWithKnownAppearance()
    {
        BuiltInCategories.All.Select(c => c.Category).ShouldBe(Enum.GetValues<ExpenseCategory>());
        BuiltInCategories.All.ShouldAllBe(c => CategoryAppearance.Icons.Contains(c.Icon) && CategoryAppearance.Colours.Contains(c.Colour));
    }

    /// <summary>A sent code is read into its stored form.</summary>
    [Theory]
    [InlineData(" groceries ", "Groceries")]
    [InlineData("OTHER", "Other")]
    [InlineData("0193F2A0B1C27D4E8F90A1B2C3D4E5F6", "0193f2a0b1c27d4e8f90a1b2c3d4e5f6")]
    public void TryParse_KnownForm_ReturnsStoredForm(string sent, string stored)
    {
        ExpenseCategoryCode.TryParse(sent, out var code).ShouldBeTrue();
        code.Value.ShouldBe(stored);
    }

    /// <summary>A number, free text and a hyphenated UUID are not codes.</summary>
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("1")]
    [InlineData("Pets")]
    [InlineData("0193f2a0-b1c2-7d4e-8f90-a1b2c3d4e5f6")]
    public void TryParse_OtherText_Fails(string? sent)
        => ExpenseCategoryCode.TryParse(sent, out _).ShouldBeFalse();

    /// <summary>An added category fits the column and counts as Other for versions that know only numbers.</summary>
    [Fact]
    public void New_Code_FitsAndFallsBackToOther()
    {
        var code = ExpenseCategoryCode.New();

        code.Value.Length.ShouldBe(ExpenseCategoryCode.MaxLength);
        code.BuiltIn.ShouldBeNull();
        code.LegacyCategory.ShouldBe(ExpenseCategory.Other);
        ExpenseCategoryCode.TryParse(code.Value, out var parsed).ShouldBeTrue();
        parsed.ShouldBe(code);
    }

    /// <summary>A stored request without a code equals the same request with one, and added categories never equal Other.</summary>
    [Fact]
    public void Matches_StoredWithoutCode_ComparesTheResolvedCategory()
    {
        var stored = new ExpenseRequest(
            "Create", Guid.NewGuid(), "5.00", ExpenseCategory.Other, new DateOnly(2026, 10, 1), FundingSource.HouseholdFunds, null, []);

        stored.Matches(stored with { CategoryCode = "Other" }).ShouldBeTrue();
        stored.Matches(stored with { CategoryCode = ExpenseCategoryCode.New().Value }).ShouldBeFalse();
    }
}
