using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using VentaGamer.Domain.Entities;

namespace VentaGamer.Infrastructure.Persistence.Configurations;

public class WishlistItemConfiguration : IEntityTypeConfiguration<WishlistItem>
{
    public void Configure(EntityTypeBuilder<WishlistItem> builder)
    {
        builder.ToTable("WishlistItems");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.TargetPrice).HasPrecision(18, 2);
        builder.Property(x => x.LastSeenPrice).HasPrecision(18, 2);
        builder.HasIndex(x => new { x.UserId, x.ProductId }).IsUnique();
        // El agente vigia busca "quien sigue este producto" en cada evento de precio/stock.
        builder.HasIndex(x => x.ProductId);
        builder.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        builder.HasOne(x => x.Product).WithMany().HasForeignKey(x => x.ProductId).OnDelete(DeleteBehavior.Cascade);
    }
}

public class SavedBuildConfiguration : IEntityTypeConfiguration<SavedBuild>
{
    public void Configure(EntityTypeBuilder<SavedBuild> builder)
    {
        builder.ToTable("SavedBuilds");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Name).IsRequired().HasMaxLength(SavedBuild.NameMaxLength);
        builder.HasIndex(x => new { x.UserId, x.UpdatedAtUtc });
        builder.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        builder.HasMany(x => x.Items).WithOne().HasForeignKey(i => i.SavedBuildId).OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(x => x.Items).UsePropertyAccessMode(PropertyAccessMode.Field);
    }
}

public class SavedBuildItemConfiguration : IEntityTypeConfiguration<SavedBuildItem>
{
    public void Configure(EntityTypeBuilder<SavedBuildItem> builder)
    {
        builder.ToTable("SavedBuildItems");
        builder.HasKey(x => x.Id);
        builder.HasIndex(x => new { x.SavedBuildId, x.ProductId }).IsUnique();
        builder.HasOne(x => x.Product).WithMany().HasForeignKey(x => x.ProductId).OnDelete(DeleteBehavior.Restrict);
    }
}
