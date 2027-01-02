namespace Budget.Infrastructure.Persistence.Configurations;

using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using BudgetAggregate = Budget.Domain.Aggregates.Budget;

internal sealed class BudgetCategoryConfiguration : IEntityTypeConfiguration<BudgetCategory>
{
    public void Configure(EntityTypeBuilder<BudgetCategory> builder)
    {
        builder.ToTable("budget_categories");

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasConversion(id => id.Value, v => BudgetCategoryId.From(v)).HasColumnName("id");
        builder.Property(x => x.BudgetId).HasConversion(id => id.Value, v => BudgetId.From(v)).HasColumnName("budget_id");
        builder.HasOne<BudgetAggregate>().WithMany().HasForeignKey(x => x.BudgetId).OnDelete(DeleteBehavior.Restrict);

        builder.Property(x => x.Code).HasCategoryCodeConversion().HasColumnName("code");
        builder.Property(x => x.Name).HasMaxLength(BudgetCategory.MaxNameLength).HasColumnName("name");
        builder.Property(x => x.Icon).HasMaxLength(CategoryAppearance.MaxLength).HasColumnName("icon");
        builder.Property(x => x.Colour).HasMaxLength(CategoryAppearance.MaxLength).HasColumnName("colour");
        builder.Property(x => x.IsArchived).HasColumnName("is_archived");
        builder.Property(x => x.Revision).HasColumnName("revision");

        // Maps to PostgreSQL's xmin system column — no schema change. See BudgetCategory.Version.
        builder.Property(x => x.Version).IsRowVersion();

        builder.HasIndex(x => new { x.BudgetId, x.Code }).IsUnique().HasDatabaseName("ux_budget_categories_code");
    }
}
