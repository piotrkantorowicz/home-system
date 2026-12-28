using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DietPlanner.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class KeepEatenProductOrder : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "position",
                table: "meal_entry_actual_products",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            // The entered order of older rows was never stored; by id they at least get a fixed one.
            migrationBuilder.Sql("""
                UPDATE meal_entry_actual_products AS line
                SET position = ordered.position
                FROM (
                    SELECT id, row_number() OVER (PARTITION BY meal_entry_id ORDER BY id) - 1 AS position
                    FROM meal_entry_actual_products
                ) AS ordered
                WHERE ordered.id = line.id;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "position",
                table: "meal_entry_actual_products");
        }
    }
}
