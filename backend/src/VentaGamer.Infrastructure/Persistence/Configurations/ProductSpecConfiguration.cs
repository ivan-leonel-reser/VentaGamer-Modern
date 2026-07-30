using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using VentaGamer.Domain.Entities;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Infrastructure.Persistence.Configurations;

public class ProductSpecConfiguration : IEntityTypeConfiguration<ProductSpec>
{
    public void Configure(EntityTypeBuilder<ProductSpec> b)
    {
        b.ToTable("ProductSpecs");

        // La PK es la FK: 1:1 estricto con Product.
        b.HasKey(x => x.ProductId);
        b.Property(x => x.ProductId).ValueGeneratedNever();

        b.HasOne(x => x.Product)
            .WithOne(p => p.Spec)
            .HasForeignKey<ProductSpec>(x => x.ProductId)
            .OnDelete(DeleteBehavior.Cascade);

        // El enum va como string: la tabla se lee sin diccionario y reordenar el enum
        // en C# no reinterpreta filas existentes.
        b.Property(x => x.ComponentType)
            .HasConversion<string>()
            .HasMaxLength(20)
            .IsRequired();

        b.Property(x => x.Brand).IsRequired().HasMaxLength(40);
        b.Property(x => x.Model).IsRequired().HasMaxLength(80);
        b.Property(x => x.Description).HasMaxLength(500);

        b.Property(x => x.Socket).HasMaxLength(20);
        b.Property(x => x.MemoryType).HasMaxLength(10);
        b.Property(x => x.FormFactor).HasMaxLength(20);
        b.Property(x => x.SupportedFormFactors).HasMaxLength(60);
        b.Property(x => x.Chipset).HasMaxLength(20);
        b.Property(x => x.EfficiencyRating).HasMaxLength(20);
        b.Property(x => x.StorageInterface).HasMaxLength(20);
        b.Property(x => x.SupportedSockets).HasMaxLength(80);
        b.Property(x => x.PcieVersion).HasMaxLength(10);
        b.Property(x => x.BoostClockGhz).HasColumnType("decimal(4,2)");

        // Los tres filtros que el motor usa en caliente.
        b.HasIndex(x => x.ComponentType);
        b.HasIndex(x => new { x.ComponentType, x.Socket });
        b.HasIndex(x => new { x.ComponentType, x.MemoryType });
    }
}
