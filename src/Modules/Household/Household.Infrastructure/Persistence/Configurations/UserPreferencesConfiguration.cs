namespace Household.Infrastructure.Persistence.Configurations;

using Household.Domain.Aggregates;
using Household.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

internal sealed class UserPreferencesConfiguration : IEntityTypeConfiguration<UserPreferences>
{
    private const int MaxValueLength = 16;

    public void Configure(EntityTypeBuilder<UserPreferences> builder)
    {
        builder.ToTable("user_preferences");

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id)
            .HasConversion(id => id.AuthSubject, value => new UserPreferencesId(value))
            .HasMaxLength(255)
            .HasColumnName("auth_subject");

        builder.Property(x => x.Language).HasMaxLength(MaxValueLength).HasColumnName("language");
        builder.Property(x => x.Theme).HasMaxLength(MaxValueLength).HasColumnName("theme");
        builder.Property(x => x.Palette).HasMaxLength(MaxValueLength).HasColumnName("palette");
        builder.Property(x => x.EnergyUnit).HasMaxLength(MaxValueLength).HasColumnName("energy_unit");
        builder.Property(x => x.WeightUnit).HasMaxLength(MaxValueLength).HasColumnName("weight_unit");
        builder.Property(x => x.VolumeUnit).HasMaxLength(MaxValueLength).HasColumnName("volume_unit");
        builder.Property(x => x.WeekStart).HasMaxLength(MaxValueLength).HasColumnName("week_start");
        builder.Property(x => x.ThinSpaceThousands).HasColumnName("thin_space_thousands");
        builder.Property(x => x.UpdatedAt).HasColumnName("updated_at");
    }
}
