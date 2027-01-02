using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Budget.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddMonthlyPlans : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "monthly_plans",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    budget_id = table.Column<Guid>(type: "uuid", nullable: false),
                    owner_person_id = table.Column<Guid>(type: "uuid", nullable: true),
                    month_start = table.Column<DateOnly>(type: "date", nullable: false),
                    expected_income = table.Column<decimal>(type: "numeric(18,2)", nullable: true),
                    expected_contributions = table.Column<decimal>(type: "numeric(18,2)", nullable: true),
                    to_shared_costs = table.Column<decimal>(type: "numeric(18,2)", nullable: true),
                    revision = table.Column<int>(type: "integer", nullable: false),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_monthly_plans", x => x.id);
                    table.CheckConstraint("ck_monthly_plans_expected_contributions", "expected_contributions BETWEEN 0 AND 9999999999.99");
                    table.CheckConstraint("ck_monthly_plans_expected_income", "expected_income BETWEEN 0 AND 9999999999.99");
                    table.CheckConstraint("ck_monthly_plans_month_start", "EXTRACT(DAY FROM month_start) = 1");
                    table.CheckConstraint("ck_monthly_plans_scope_fields", "CASE WHEN owner_person_id IS NULL THEN to_shared_costs IS NULL ELSE expected_contributions IS NULL END");
                    table.CheckConstraint("ck_monthly_plans_to_shared_costs", "to_shared_costs BETWEEN 0 AND 9999999999.99");
                    table.ForeignKey(
                        name: "FK_monthly_plans_budgets_budget_id",
                        column: x => x.budget_id,
                        principalTable: "budgets",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "monthly_plan_categories",
                columns: table => new
                {
                    plan_id = table.Column<Guid>(type: "uuid", nullable: false),
                    category = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    amount = table.Column<decimal>(type: "numeric(18,2)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_monthly_plan_categories", x => new { x.plan_id, x.category });
                    table.CheckConstraint("ck_monthly_plan_categories_amount", "amount >= 0 AND amount <= 9999999999.99");
                    table.ForeignKey(
                        name: "FK_monthly_plan_categories_monthly_plans_plan_id",
                        column: x => x.plan_id,
                        principalTable: "monthly_plans",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ux_monthly_plans_budget_month_owner",
                table: "monthly_plans",
                columns: new[] { "budget_id", "month_start", "owner_person_id" },
                unique: true)
                .Annotation("Npgsql:NullsDistinct", false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "monthly_plan_categories");

            migrationBuilder.DropTable(
                name: "monthly_plans");
        }
    }
}
