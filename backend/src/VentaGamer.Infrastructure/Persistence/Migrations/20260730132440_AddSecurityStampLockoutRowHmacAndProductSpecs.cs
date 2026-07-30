using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VentaGamer.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddSecurityStampLockoutRowHmacAndProductSpecs : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "LockoutEndUtc",
                table: "Users",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SecurityStamp",
                table: "Users",
                type: "nvarchar(64)",
                maxLength: 64,
                nullable: false,
                defaultValueSql: "REPLACE(CONVERT(nvarchar(36), NEWID()), '-', '')");

            migrationBuilder.AddColumn<string>(
                name: "RowHmac",
                table: "Orders",
                type: "nvarchar(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "ProductSpecs",
                columns: table => new
                {
                    ProductId = table.Column<int>(type: "int", nullable: false),
                    ComponentType = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    Brand = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    Model = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: false),
                    Description = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true),
                    Socket = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true),
                    MemoryType = table.Column<string>(type: "nvarchar(10)", maxLength: 10, nullable: true),
                    MemorySpeedMhz = table.Column<int>(type: "int", nullable: true),
                    MemoryCapacityGb = table.Column<int>(type: "int", nullable: true),
                    MemoryModules = table.Column<int>(type: "int", nullable: true),
                    MemorySlots = table.Column<int>(type: "int", nullable: true),
                    MaxMemoryGb = table.Column<int>(type: "int", nullable: true),
                    FormFactor = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true),
                    SupportedFormFactors = table.Column<string>(type: "nvarchar(60)", maxLength: 60, nullable: true),
                    Chipset = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true),
                    TdpWatts = table.Column<int>(type: "int", nullable: true),
                    RecommendedPsuWatts = table.Column<int>(type: "int", nullable: true),
                    PowerWatts = table.Column<int>(type: "int", nullable: true),
                    EfficiencyRating = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true),
                    HasIntegratedGraphics = table.Column<bool>(type: "bit", nullable: true),
                    RequiresCooler = table.Column<bool>(type: "bit", nullable: true),
                    Cores = table.Column<int>(type: "int", nullable: true),
                    Threads = table.Column<int>(type: "int", nullable: true),
                    BoostClockGhz = table.Column<decimal>(type: "decimal(4,2)", nullable: true),
                    VramGb = table.Column<int>(type: "int", nullable: true),
                    LengthMm = table.Column<int>(type: "int", nullable: true),
                    HeightMm = table.Column<int>(type: "int", nullable: true),
                    CoolerTdpRating = table.Column<int>(type: "int", nullable: true),
                    SupportedSockets = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: true),
                    MaxGpuLengthMm = table.Column<int>(type: "int", nullable: true),
                    MaxCoolerHeightMm = table.Column<int>(type: "int", nullable: true),
                    StorageInterface = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true),
                    StorageCapacityGb = table.Column<int>(type: "int", nullable: true),
                    M2Slots = table.Column<int>(type: "int", nullable: true),
                    SataPorts = table.Column<int>(type: "int", nullable: true),
                    PcieVersion = table.Column<string>(type: "nvarchar(10)", maxLength: 10, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ProductSpecs", x => x.ProductId);
                    table.ForeignKey(
                        name: "FK_ProductSpecs_Products_ProductId",
                        column: x => x.ProductId,
                        principalTable: "Products",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ProductSpecs_ComponentType",
                table: "ProductSpecs",
                column: "ComponentType");

            migrationBuilder.CreateIndex(
                name: "IX_ProductSpecs_ComponentType_MemoryType",
                table: "ProductSpecs",
                columns: new[] { "ComponentType", "MemoryType" });

            migrationBuilder.CreateIndex(
                name: "IX_ProductSpecs_ComponentType_Socket",
                table: "ProductSpecs",
                columns: new[] { "ComponentType", "Socket" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ProductSpecs");

            migrationBuilder.DropColumn(
                name: "LockoutEndUtc",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "SecurityStamp",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "RowHmac",
                table: "Orders");
        }
    }
}
