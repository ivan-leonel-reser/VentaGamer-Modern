using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using VentaGamer.Domain.Entities;

namespace VentaGamer.Infrastructure.Persistence.Configurations;

public class AiPendingActionConfiguration : IEntityTypeConfiguration<AiPendingAction>
{
    public void Configure(EntityTypeBuilder<AiPendingAction> builder)
    {
        builder.ToTable("AiPendingActions");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).ValueGeneratedNever();
        builder.Property(x => x.Kind).IsRequired().HasMaxLength(40);
        builder.Property(x => x.PayloadJson).IsRequired().HasMaxLength(1000);
        builder.Property(x => x.Summary).IsRequired().HasMaxLength(AiPendingAction.SummaryMaxLength);
        builder.Property(x => x.Status).HasConversion<string>().HasMaxLength(20);
        builder.Property(x => x.FailureCode).HasMaxLength(60);
        builder.HasIndex(x => new { x.UserId, x.Status, x.ExpiresAtUtc });
        builder.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}
