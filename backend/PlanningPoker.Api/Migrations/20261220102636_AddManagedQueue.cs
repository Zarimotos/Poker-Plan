using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PlanningPoker.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddManagedQueue : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "CreationKey",
                table: "Tasks",
                type: "character varying(128)",
                maxLength: 128,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsManual",
                table: "Tasks",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int>(
                name: "OriginalPosition",
                table: "Tasks",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            // Before queue management the stored positions always matched the order of valid CSV rows.
            migrationBuilder.Sql("""UPDATE "Tasks" SET "OriginalPosition" = "Position" """);

            migrationBuilder.AddColumn<bool>(
                name: "WasSkipped",
                table: "Tasks",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<char>(
                name: "StandardDelimiter",
                table: "Sessions",
                type: "character(1)",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Tasks_SessionId_CreationKey",
                table: "Tasks",
                columns: new[] { "SessionId", "CreationKey" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Tasks_SessionId_CreationKey",
                table: "Tasks");

            migrationBuilder.DropColumn(
                name: "CreationKey",
                table: "Tasks");

            migrationBuilder.DropColumn(
                name: "IsManual",
                table: "Tasks");

            migrationBuilder.DropColumn(
                name: "OriginalPosition",
                table: "Tasks");

            migrationBuilder.DropColumn(
                name: "WasSkipped",
                table: "Tasks");

            migrationBuilder.DropColumn(
                name: "StandardDelimiter",
                table: "Sessions");
        }
    }
}
