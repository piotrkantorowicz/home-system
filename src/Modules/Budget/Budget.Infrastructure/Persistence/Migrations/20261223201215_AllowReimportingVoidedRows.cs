using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Budget.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AllowReimportingVoidedRows : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ux_expenses_import_source",
                table: "expenses");

            migrationBuilder.CreateIndex(
                name: "ux_expenses_import_source",
                table: "expenses",
                columns: new[] { "budget_id", "import_scope", "import_source_key" },
                unique: true,
                filter: "import_source_key IS NOT NULL AND NOT is_voided");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ux_expenses_import_source",
                table: "expenses");

            migrationBuilder.CreateIndex(
                name: "ux_expenses_import_source",
                table: "expenses",
                columns: new[] { "budget_id", "import_scope", "import_source_key" },
                unique: true,
                filter: "import_source_key IS NOT NULL");
        }
    }
}
