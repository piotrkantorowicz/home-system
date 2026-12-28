using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Household.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ClearLeftoverAddresses : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Data only: nothing uses the address of a managed person without a household, so it is not kept.
            migrationBuilder.Sql(
                """
                UPDATE persons p
                SET email = NULL, takeover_account_id = NULL, updated_at = now()
                WHERE p.is_managed
                  AND (p.email IS NOT NULL OR p.takeover_account_id IS NOT NULL)
                  AND NOT EXISTS (SELECT 1 FROM household_members m WHERE m.person_id = p.id);
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Nothing to undo: the schema is the same, and the addresses are gone.
        }
    }
}
