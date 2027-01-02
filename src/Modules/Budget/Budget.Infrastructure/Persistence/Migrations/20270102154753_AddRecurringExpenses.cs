using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Budget.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddRecurringExpenses : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "recurring_expenses",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    budget_id = table.Column<Guid>(type: "uuid", nullable: false),
                    budget_account_id = table.Column<Guid>(type: "uuid", nullable: false),
                    amount = table.Column<decimal>(type: "numeric(18,2)", nullable: false),
                    category = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    description = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true),
                    merchant = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true),
                    funding_source = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    paid_by_person_id = table.Column<Guid>(type: "uuid", nullable: true),
                    paid_by_display_name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    interval = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    starts_on = table.Column<DateOnly>(type: "date", nullable: false),
                    ends_on = table.Column<DateOnly>(type: "date", nullable: true),
                    paused_on = table.Column<DateOnly>(type: "date", nullable: true),
                    added_by_person_id = table.Column<Guid>(type: "uuid", nullable: false),
                    added_by_display_name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    client_request_id = table.Column<Guid>(type: "uuid", nullable: false),
                    request = table.Column<string>(type: "text", nullable: false),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    revision = table.Column<int>(type: "integer", nullable: false),
                    xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_recurring_expenses", x => x.id);
                    table.CheckConstraint("ck_recurring_expenses_amount_range", "amount > 0 AND amount <= 9999999999.99");
                    table.CheckConstraint("ck_recurring_expenses_payer_matches_funding", "(funding_source = 'HouseholdFunds') = (paid_by_person_id IS NULL)");
                    table.ForeignKey(
                        name: "FK_recurring_expenses_budget_accounts_budget_account_id_budget~",
                        columns: x => new { x.budget_account_id, x.budget_id },
                        principalTable: "budget_accounts",
                        principalColumns: new[] { "id", "budget_id" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "recurring_entries",
                columns: table => new
                {
                    recurring_expense_id = table.Column<Guid>(type: "uuid", nullable: false),
                    due_on = table.Column<DateOnly>(type: "date", nullable: false),
                    status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    expense_id = table.Column<Guid>(type: "uuid", nullable: true),
                    decided_by_person_id = table.Column<Guid>(type: "uuid", nullable: false),
                    decided_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_recurring_entries", x => new { x.recurring_expense_id, x.due_on });
                    table.CheckConstraint("ck_recurring_entries_expense_matches_status", "(status = 'Confirmed') = (expense_id IS NOT NULL)");
                    table.ForeignKey(
                        name: "FK_recurring_entries_expenses_expense_id",
                        column: x => x.expense_id,
                        principalTable: "expenses",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_recurring_entries_recurring_expenses_recurring_expense_id",
                        column: x => x.recurring_expense_id,
                        principalTable: "recurring_expenses",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "recurring_expense_participants",
                columns: table => new
                {
                    recurring_expense_id = table.Column<Guid>(type: "uuid", nullable: false),
                    person_id = table.Column<Guid>(type: "uuid", nullable: false),
                    person_display_name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_recurring_expense_participants", x => new { x.recurring_expense_id, x.person_id });
                    table.ForeignKey(
                        name: "FK_recurring_expense_participants_recurring_expenses_recurring~",
                        column: x => x.recurring_expense_id,
                        principalTable: "recurring_expenses",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ux_recurring_entries_expense",
                table: "recurring_entries",
                column: "expense_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_recurring_expenses_budget_account_id_budget_id",
                table: "recurring_expenses",
                columns: new[] { "budget_account_id", "budget_id" });

            migrationBuilder.CreateIndex(
                name: "ux_recurring_expenses_request",
                table: "recurring_expenses",
                columns: new[] { "budget_id", "added_by_person_id", "client_request_id" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "recurring_entries");

            migrationBuilder.DropTable(
                name: "recurring_expense_participants");

            migrationBuilder.DropTable(
                name: "recurring_expenses");
        }
    }
}
