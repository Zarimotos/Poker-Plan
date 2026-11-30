using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PlanningPoker.Api.Migrations
{
    /// <inheritdoc />
    public partial class InvalidateLegacyCsvPreviews : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Older mapped drafts could have shared an ID across multiple mappings.
            migrationBuilder.Sql("""
                UPDATE "CsvImports"
                SET "PreviewId" = gen_random_uuid()
                WHERE NOT "Confirmed" AND "MappingJson" IS NOT NULL;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Previously issued ambiguous IDs cannot be safely restored.
        }
    }
}
