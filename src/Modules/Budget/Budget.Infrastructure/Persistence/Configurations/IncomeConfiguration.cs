namespace Budget.Infrastructure.Persistence.Configurations;

using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using BudgetAggregate = Budget.Domain.Aggregates.Budget;

internal sealed class IncomeConfiguration : IEntityTypeConfiguration<Income>
{
    public void Configure(EntityTypeBuilder<Income> builder)
    {
        builder.ToTable("incomes", t =>
        {
            t.HasCheckConstraint("ck_incomes_amount_range", "amount > 0 AND amount <= 9999999999.99");
            t.HasCheckConstraint("ck_incomes_owner_matches_visibility", "(visibility = 'Personal') = (owner_person_id IS NOT NULL)");
        });

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasConversion(id => id.Value, v => IncomeId.From(v)).HasColumnName("id");
        builder.Property(x => x.BudgetId).HasConversion(id => id.Value, v => BudgetId.From(v)).HasColumnName("budget_id");
        builder.HasOne<BudgetAggregate>().WithMany().HasForeignKey(x => x.BudgetId).OnDelete(DeleteBehavior.Restrict);

        builder.Property(x => x.Amount).HasColumnType("numeric(18,2)").HasColumnName("amount");
        builder.Property(x => x.ReceivedOn).HasColumnName("received_on");
        builder.Property(x => x.Source).IsRequired().HasMaxLength(Income.MaxSourceLength).HasColumnName("source");
        builder.Property(x => x.Note).HasMaxLength(Income.MaxNoteLength).HasColumnName("note");
        builder.Property(x => x.Visibility).HasConversion<string>().HasMaxLength(16).HasColumnName("visibility");
        builder.Property(x => x.OwnerPersonId).HasColumnName("owner_person_id");
        builder.Property(x => x.AddedByPersonId).HasColumnName("added_by_person_id");
        builder.Property(x => x.AddedByDisplayName).IsRequired().HasMaxLength(200).HasColumnName("added_by_display_name");
        builder.Property(x => x.CreatedAt).HasColumnName("created_at");
        builder.Property(x => x.Revision).HasColumnName("revision");
        builder.Property(x => x.IsVoided).HasColumnName("is_voided");
        builder.Property(x => x.VoidedAt).HasColumnName("voided_at");

        // Maps to PostgreSQL's xmin system column — no schema change. See Income.Version.
        builder.Property(x => x.Version).IsRowVersion();

        builder.HasIndex(x => new { x.BudgetId, x.ReceivedOn, x.Id }).IsDescending(false, true, true)
            .HasDatabaseName("ix_incomes_budget_date_id");

        builder.HasMany(x => x.Revisions).WithOne().HasForeignKey(r => r.IncomeId).OnDelete(DeleteBehavior.Restrict);
        builder.Navigation(x => x.Revisions).UsePropertyAccessMode(PropertyAccessMode.Field);
    }
}
