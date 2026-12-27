using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DietPlanner.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddEatenProductsNutrition : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "eaten_products_calories",
                table: "meal_entries",
                type: "numeric",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "eaten_products_carbs",
                table: "meal_entries",
                type: "numeric",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "eaten_products_fat",
                table: "meal_entries",
                type: "numeric",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "eaten_products_fiber",
                table: "meal_entries",
                type: "numeric",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "eaten_products_protein",
                table: "meal_entries",
                type: "numeric",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "eaten_products_calories",
                table: "meal_entries");

            migrationBuilder.DropColumn(
                name: "eaten_products_carbs",
                table: "meal_entries");

            migrationBuilder.DropColumn(
                name: "eaten_products_fat",
                table: "meal_entries");

            migrationBuilder.DropColumn(
                name: "eaten_products_fiber",
                table: "meal_entries");

            migrationBuilder.DropColumn(
                name: "eaten_products_protein",
                table: "meal_entries");
        }
    }
}
