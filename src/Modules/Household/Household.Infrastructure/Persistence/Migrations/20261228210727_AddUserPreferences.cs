using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Household.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddUserPreferences : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "user_preferences",
                columns: table => new
                {
                    auth_subject = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                    language = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    theme = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    palette = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    energy_unit = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    weight_unit = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    volume_unit = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    week_start = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    thin_space_thousands = table.Column<bool>(type: "boolean", nullable: true),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_user_preferences", x => x.auth_subject);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "user_preferences");
        }
    }
}
