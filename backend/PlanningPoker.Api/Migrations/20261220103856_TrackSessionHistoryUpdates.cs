using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PlanningPoker.Api.Migrations
{
    /// <inheritdoc />
    public partial class TrackSessionHistoryUpdates : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "HistoryErrorCode",
                table: "Sessions",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "HistoryPendingUntil",
                table: "Sessions",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "HistoryRevision",
                table: "Sessions",
                type: "bigint",
                nullable: false,
                defaultValue: 0L);

            migrationBuilder.AddColumn<long>(
                name: "HistoryVersion",
                table: "Sessions",
                type: "bigint",
                nullable: false,
                defaultValue: 0L);

            migrationBuilder.Sql("""
                UPDATE "Sessions" AS s
                SET "HistoryVersion" = GREATEST(1, s."Revision"), "HistoryRevision" = s."Revision"
                FROM "History" AS h
                WHERE s."Id" = h."SessionId"
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "HistoryErrorCode",
                table: "Sessions");

            migrationBuilder.DropColumn(
                name: "HistoryPendingUntil",
                table: "Sessions");

            migrationBuilder.DropColumn(
                name: "HistoryRevision",
                table: "Sessions");

            migrationBuilder.DropColumn(
                name: "HistoryVersion",
                table: "Sessions");
        }
    }
}
