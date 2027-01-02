namespace Budget.Infrastructure.Persistence.Configurations;

using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

/// <summary>How every table stores a category code.</summary>
internal static class CategoryCodeConversion
{
    public static PropertyBuilder<ExpenseCategoryCode> HasCategoryCodeConversion(this PropertyBuilder<ExpenseCategoryCode> property)
        => property.HasConversion(code => code.Value, value => ExpenseCategoryCode.From(value)).HasMaxLength(ExpenseCategoryCode.MaxLength);
}
