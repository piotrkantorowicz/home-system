using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DietPlanner.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class OrderMealSlotsByTime : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Schedules saved before the aggregate ordered its slots by time; slots at the same time keep their order.
            migrationBuilder.Sql("""
                UPDATE meal_slots AS slot
                SET sort_order = ordered.position
                FROM (
                    SELECT id,
                           row_number() OVER (PARTITION BY meal_schedule_config_id ORDER BY default_time, sort_order, id) - 1 AS position
                    FROM meal_slots
                ) AS ordered
                WHERE ordered.id = slot.id AND slot.sort_order <> ordered.position;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // The earlier order was not kept, and the previous version works with this one.
        }
    }
}
