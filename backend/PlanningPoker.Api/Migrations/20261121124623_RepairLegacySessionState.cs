using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PlanningPoker.Api.Migrations
{
    /// <inheritdoc />
    public partial class RepairLegacySessionState : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("UPDATE \"Sessions\" SET \"Status\" = 'CREATED' WHERE \"Status\" = ''");
            migrationBuilder.Sql("UPDATE \"Sessions\" SET \"UpdatedAt\" = \"CreatedAt\" WHERE \"UpdatedAt\" < '1900-01-01'");

        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {

        }
    }
}

