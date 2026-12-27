using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Investments.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddContributionRequestId : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "client_request_id",
                table: "contributions",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ux_contributions_request_identity",
                table: "contributions",
                columns: new[] { "household_id", "recorded_by_person_id", "client_request_id" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ux_contributions_request_identity",
                table: "contributions");

            migrationBuilder.DropColumn(
                name: "client_request_id",
                table: "contributions");
        }
    }
}
