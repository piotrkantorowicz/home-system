namespace DietPlanner.Infrastructure.Persistence.Configurations;

using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Ledgers;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

internal sealed class PlannedMealNoticeConfiguration : IEntityTypeConfiguration<PlannedMealNotice>
{
    public void Configure(EntityTypeBuilder<PlannedMealNotice> builder)
    {
        builder.ToTable("planned_meal_notices");

        builder.HasKey(x => x.MealEntryId);

        builder.Property(x => x.MealEntryId)
            .HasConversion(id => id.Value, value => MealEntryId.From(value))
            .HasColumnName("meal_entry_id");

        builder.Property(x => x.PersonId)
            .HasColumnName("person_id");

        builder.Property(x => x.PlannedByPersonId)
            .HasColumnName("planned_by_person_id");

        builder.Property(x => x.CreatedAt)
            .HasColumnName("created_at");

        // Nobody is told about a meal that was deleted again.
        builder.HasOne<MealEntry>()
            .WithOne()
            .HasForeignKey<PlannedMealNotice>(x => x.MealEntryId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
