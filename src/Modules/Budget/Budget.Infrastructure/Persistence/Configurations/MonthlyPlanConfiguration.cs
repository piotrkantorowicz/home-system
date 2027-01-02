namespace Budget.Infrastructure.Persistence.Configurations;

using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using BudgetAggregate = Budget.Domain.Aggregates.Budget;

internal sealed class MonthlyPlanConfiguration : IEntityTypeConfiguration<MonthlyPlan>
{
    public void Configure(EntityTypeBuilder<MonthlyPlan> builder)
    {
        builder.ToTable("monthly_plans", t =>
        {
            t.HasCheckConstraint("ck_monthly_plans_expected_income", "expected_income BETWEEN 0 AND 9999999999.99");
            t.HasCheckConstraint("ck_monthly_plans_expected_contributions", "expected_contributions BETWEEN 0 AND 9999999999.99");
            t.HasCheckConstraint("ck_monthly_plans_to_shared_costs", "to_shared_costs BETWEEN 0 AND 9999999999.99");
            t.HasCheckConstraint("ck_monthly_plans_month_start", "EXTRACT(DAY FROM month_start) = 1");
            t.HasCheckConstraint(
                "ck_monthly_plans_scope_fields",
                "CASE WHEN owner_person_id IS NULL THEN to_shared_costs IS NULL ELSE expected_contributions IS NULL END");
        });

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasConversion(id => id.Value, v => MonthlyPlanId.From(v)).HasColumnName("id");
        builder.Property(x => x.BudgetId).HasConversion(id => id.Value, v => BudgetId.From(v)).HasColumnName("budget_id");
        builder.HasOne<BudgetAggregate>().WithMany().HasForeignKey(x => x.BudgetId).OnDelete(DeleteBehavior.Restrict);
        builder.Property(x => x.OwnerPersonId).HasColumnName("owner_person_id");
        builder.Property(x => x.MonthStart).HasColumnName("month_start");
        builder.Property(x => x.ExpectedIncome).HasColumnType("numeric(18,2)").HasColumnName("expected_income");
        builder.Property(x => x.ExpectedContributions).HasColumnType("numeric(18,2)").HasColumnName("expected_contributions");
        builder.Property(x => x.ToSharedCosts).HasColumnType("numeric(18,2)").HasColumnName("to_shared_costs");
        builder.Property(x => x.Revision).HasColumnName("revision");
        builder.Property(x => x.UpdatedAt).HasColumnName("updated_at");
        builder.Ignore(x => x.Amounts);

        // Maps to PostgreSQL's xmin system column — no schema change. See MonthlyPlan.Version.
        builder.Property(x => x.Version).IsRowVersion();

        // The shared plan has no owner, and there is one of it as well.
        builder.HasIndex(x => new { x.BudgetId, x.MonthStart, x.OwnerPersonId }).IsUnique().AreNullsDistinct(false)
            .HasDatabaseName("ux_monthly_plans_budget_month_owner");

        builder.OwnsMany(x => x.Categories, category =>
        {
            category.ToTable("monthly_plan_categories", t =>
                t.HasCheckConstraint("ck_monthly_plan_categories_amount", "amount >= 0 AND amount <= 9999999999.99"));
            category.WithOwner().HasForeignKey(c => c.PlanId);
            category.Property(c => c.PlanId).HasConversion(id => id.Value, v => MonthlyPlanId.From(v)).HasColumnName("plan_id");
            category.Property(c => c.Category).HasCategoryCodeConversion().ValueGeneratedNever().HasColumnName("category");
            category.HasKey(c => new { c.PlanId, c.Category });
            category.Property(c => c.Amount).HasColumnType("numeric(18,2)").HasColumnName("amount");
        });
        builder.Navigation(x => x.Categories).UsePropertyAccessMode(PropertyAccessMode.Field);
    }
}
