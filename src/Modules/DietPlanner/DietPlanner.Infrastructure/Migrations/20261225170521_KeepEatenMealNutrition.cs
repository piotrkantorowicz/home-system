using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DietPlanner.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class KeepEatenMealNutrition : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "eaten_calories",
                table: "meal_entries",
                type: "numeric",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "eaten_carbs",
                table: "meal_entries",
                type: "numeric",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "eaten_fat",
                table: "meal_entries",
                type: "numeric",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "eaten_fiber",
                table: "meal_entries",
                type: "numeric",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "eaten_protein",
                table: "meal_entries",
                type: "numeric",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "eaten_calories",
                table: "meal_entries");

            migrationBuilder.DropColumn(
                name: "eaten_carbs",
                table: "meal_entries");

            migrationBuilder.DropColumn(
                name: "eaten_fat",
                table: "meal_entries");

            migrationBuilder.DropColumn(
                name: "eaten_fiber",
                table: "meal_entries");

            migrationBuilder.DropColumn(
                name: "eaten_protein",
                table: "meal_entries");
        }
    }
}
