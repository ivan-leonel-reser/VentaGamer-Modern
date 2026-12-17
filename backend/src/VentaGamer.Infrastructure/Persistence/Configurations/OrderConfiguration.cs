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
        // Las filas existentes se sellaron con el formato v1 (solo cabecera).
        b.Property(x => x.HmacVersion).HasDefaultValue(1).ValueGeneratedNever();

        // U4: estado como texto (legible en la BD y estable si se reordena el enum).
        b.Property(x => x.Status).HasConversion<string>().HasMaxLength(20)
            .HasDefaultValue(Domain.Enums.OrderStatus.Placed).ValueGeneratedNever();
        b.HasIndex(x => x.Status);

        // A9: una clave de idempotencia no se puede repetir para el mismo usuario.
        b.Property(x => x.IdempotencyKey).HasMaxLength(64);
        b.HasIndex(x => new { x.UserId, x.IdempotencyKey })
            .IsUnique()
            .HasFilter("[IdempotencyKey] IS NOT NULL");

        // Concurrencia optimista para las transiciones de estado (ETag / If-Match).
        b.Property(x => x.RowVersion).IsRowVersion();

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

        b.HasMany(x => x.StatusHistory)
            .WithOne()
            .HasForeignKey(h => h.OrderId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

public class OrderStatusChangeConfiguration : IEntityTypeConfiguration<OrderStatusChange>
{
    public void Configure(EntityTypeBuilder<OrderStatusChange> b)
    {
        b.ToTable("OrderStatusChanges");
        b.HasKey(x => x.Id);
        b.Property(x => x.FromStatus).HasConversion<string>().HasMaxLength(20);
        b.Property(x => x.ToStatus).HasConversion<string>().HasMaxLength(20).IsRequired();
        b.Property(x => x.Note).HasMaxLength(300);
        b.HasIndex(x => new { x.OrderId, x.ChangedAtUtc });
    }
}

public class RefreshTokenConfiguration : IEntityTypeConfiguration<RefreshToken>
{
    public void Configure(EntityTypeBuilder<RefreshToken> b)
    {
        b.ToTable("RefreshTokens");
        b.HasKey(x => x.Id);
        b.Property(x => x.TokenHash).IsRequired().HasMaxLength(64);
        b.Property(x => x.ReplacedByHash).HasMaxLength(64);
        b.Property(x => x.SecurityStamp).IsRequired().HasMaxLength(64);
        b.Property(x => x.CreatedByIp).HasMaxLength(45);
        b.HasIndex(x => x.TokenHash).IsUnique();
        b.HasIndex(x => x.FamilyId);
        b.HasIndex(x => new { x.UserId, x.ExpiresAtUtc });
        b.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}
