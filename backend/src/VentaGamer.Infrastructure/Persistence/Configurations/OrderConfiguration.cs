using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using VentaGamer.Domain.Entities;

namespace VentaGamer.Infrastructure.Persistence.Configurations;

public class OrderConfiguration : IEntityTypeConfiguration<Order>
{
    public void Configure(EntityTypeBuilder<Order> b)
    {
        b.ToTable("Orders");
        b.HasKey(x => x.Id);

        b.Property(x => x.OrderNumber).IsRequired().HasMaxLength(40);
        b.Property(x => x.Total).HasColumnType("decimal(18,2)");

        // B3: sello HMAC-SHA256 en hexadecimal = 64 caracteres. Nullable para tolerar filas
        // anteriores a la migracion (el chequeo de integridad las reporta como "sin sello").
        b.Property(x => x.RowHmac).HasMaxLength(64);

        b.HasOne(x => x.User)
            .WithMany()
            .HasForeignKey(x => x.UserId)
            .OnDelete(DeleteBehavior.Restrict);

        b.HasIndex(x => x.OrderNumber).IsUnique();
        b.HasIndex(x => x.PlacedAtUtc);
        b.HasIndex(x => x.UserId);

        b.HasMany(x => x.Items)
            .WithOne(i => i.Order)
            .HasForeignKey(i => i.OrderId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
