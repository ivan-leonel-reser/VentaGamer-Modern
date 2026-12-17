using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using VentaGamer.Domain.Entities;

namespace VentaGamer.Infrastructure.Persistence.Configurations;

public class NotificationConfiguration : IEntityTypeConfiguration<Notification>
{
    public void Configure(EntityTypeBuilder<Notification> b)
    {
        b.ToTable("Notifications");
        b.HasKey(x => x.Id);
        b.Property(x => x.Kind).IsRequired().HasMaxLength(40);
        b.Property(x => x.Title).IsRequired().HasMaxLength(Notification.TitleMaxLength);
        b.Property(x => x.Body).IsRequired().HasMaxLength(Notification.BodyMaxLength);
        b.Property(x => x.Link).HasMaxLength(Notification.LinkMaxLength);
        b.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        // Bandeja: "mis avisos, primero los nuevos" y el contador de no leidos.
        b.HasIndex(x => new { x.UserId, x.ReadAtUtc, x.CreatedAtUtc });
        // Idempotencia del consumidor: un evento genera a lo sumo un aviso por usuario.
        b.HasIndex(x => new { x.SourceEventId, x.UserId }).IsUnique().HasFilter("[SourceEventId] IS NOT NULL");
    }
}
