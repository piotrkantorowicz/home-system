using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Household.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddProfileTakeover : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Changed by hand from false: nobody recorded who has left a household, and a person counted as new could lose
            // the data stored under their id. The app always writes the value for new people itself.
            // The previous version does not. If it ever runs again on this schema, set the column to true for everybody
            // before this version comes back.
            migrationBuilder.AddColumn<bool>(
                name: "has_joined_household",
                table: "persons",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<Guid>(
                name: "takeover_account_id",
                table: "persons",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "idx_persons_takeover_account",
                table: "persons",
                column: "takeover_account_id",
                filter: "takeover_account_id IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "idx_persons_takeover_account",
                table: "persons");

            migrationBuilder.DropColumn(
                name: "has_joined_household",
                table: "persons");

            migrationBuilder.DropColumn(
                name: "takeover_account_id",
                table: "persons");
        }
    }
}
