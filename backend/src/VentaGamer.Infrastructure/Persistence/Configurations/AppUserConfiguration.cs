using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using VentaGamer.Domain.Entities;

namespace VentaGamer.Infrastructure.Persistence.Configurations;

public class AppUserConfiguration : IEntityTypeConfiguration<AppUser>
{
    public void Configure(EntityTypeBuilder<AppUser> b)
    {
        b.ToTable("Users");
        b.HasKey(x => x.Id);

        b.Property(x => x.Username).IsRequired().HasMaxLength(60);
        b.Property(x => x.PasswordHash).IsRequired().HasMaxLength(500);

        // Version de sesion: se compara contra el claim del JWT en cada request.
        // El default SQL cubre el backfill de las filas existentes al aplicar la migracion.
        b.Property(x => x.SecurityStamp)
            .IsRequired()
            .HasMaxLength(64)
            .HasDefaultValueSql("REPLACE(CONVERT(nvarchar(36), NEWID()), '-', '')");

        // Lockout temporal por fuerza bruta (nullable: null = sin ventana activa).
        b.Property(x => x.LockoutEndUtc);

        b.HasIndex(x => x.Username).IsUnique();

        b.HasOne(x => x.Role)
            .WithMany()
            .HasForeignKey(x => x.RoleId)
            .OnDelete(DeleteBehavior.Restrict);

        b.HasOne(x => x.Language)
            .WithMany()
            .HasForeignKey(x => x.LanguageId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}
