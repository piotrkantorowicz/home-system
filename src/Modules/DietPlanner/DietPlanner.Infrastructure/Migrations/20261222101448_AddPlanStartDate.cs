using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DietPlanner.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddPlanStartDate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateOnly>(
                name: "plan_start_date",
                table: "user_goals",
                type: "date",
                nullable: true);

            // Existing plans started when their goals were first saved.
            migrationBuilder.Sql(
                "UPDATE user_goals SET plan_start_date = (created_at AT TIME ZONE 'UTC')::date;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "plan_start_date",
                table: "user_goals");
        }
    }
}
