namespace VentaGamer.UnitTests.Compatibility;

/// <summary>
/// Port de docs/validar_compat.py: el catalogo tiene que ser coherente (todo componente tiene con
/// que armarse) y el caso original del pedido (agrego RAM DDR4) tiene que recomendar bien.
/// </summary>
public class CatalogCoverageTests
{
    private static int Or0(int? v) => v ?? 0;

    private static bool CpuMobo(ComponentSnapshot c, ComponentSnapshot m) =>
        string.Equals(c.Socket, m.Socket, StringComparison.OrdinalIgnoreCase);

    private static bool RamMobo(ComponentSnapshot r, ComponentSnapshot m) =>
        string.Equals(r.MemoryType, m.MemoryType, StringComparison.OrdinalIgnoreCase)
        && Or0(r.MemoryModules) <= Or0(m.MemorySlots)
        && Or0(r.MemoryCapacityGb) <= Or0(m.MaxMemoryGb);

    private static bool CpuRam(ComponentSnapshot c, ComponentSnapshot r) => SpecValues.CsvContains(c.MemoryType, r.MemoryType);

    [Fact]
    public void El_catalogo_trae_los_85_componentes_con_ids_en_orden()
    {
        var all = Catalog.All;
        Assert.Equal(85, all.Count);
        Assert.Equal(Enumerable.Range(1, all.Count), all.Select(p => p.ProductId));
    }

    [Fact]
    public void Toda_RAM_tiene_placa_y_CPU_compatibles()
    {
        var mobos = Catalog.OfType(ComponentType.Motherboard).ToList();
        var cpus = Catalog.OfType(ComponentType.Cpu).ToList();

        Assert.All(Catalog.OfType(ComponentType.Ram), r =>
        {
            var ms = mobos.Where(m => RamMobo(r, m)).ToList();
            Assert.True(ms.Count > 0, $"RAM sin mother compatible: {r.Title}");
            Assert.True(ms.Any(m => cpus.Any(c => CpuMobo(c, m) && CpuRam(c, r))), $"RAM {r.Title}: hay mother pero ningun CPU");
        });
    }

    [Fact]
    public void Todo_CPU_tiene_placa_RAM_y_cooler_si_lo_necesita()
    {
        var mobos = Catalog.OfType(ComponentType.Motherboard).ToList();
        var rams = Catalog.OfType(ComponentType.Ram).ToList();
        var coolers = Catalog.OfType(ComponentType.Cooler).ToList();

        Assert.All(Catalog.OfType(ComponentType.Cpu), c =>
        {
            var ms = mobos.Where(m => CpuMobo(c, m)).ToList();
            Assert.True(ms.Count > 0, $"CPU sin mother: {c.Title}");
            Assert.True(rams.Any(r => CpuRam(c, r) && ms.Any(m => RamMobo(r, m))), $"CPU sin RAM compatible: {c.Title}");
            if (c.RequiresCooler == true)
                Assert.True(coolers.Any(x => SpecValues.CsvContains(x.SupportedSockets, c.Socket) && Or0(x.CoolerTdpRating) >= Or0(c.TdpWatts)),
                    $"CPU requiere cooler y ninguno disipa {c.TdpWatts}W: {c.Title}");
        });
    }

    [Fact]
    public void Toda_GPU_entra_en_algun_gabinete_y_tiene_fuente()
    {
        var cases = Catalog.OfType(ComponentType.Case).ToList();
        var psus = Catalog.OfType(ComponentType.PowerSupply).ToList();

        Assert.All(Catalog.OfType(ComponentType.Gpu), g =>
        {
            Assert.True(cases.Any(cs => Or0(g.LengthMm) <= Or0(cs.MaxGpuLengthMm)), $"GPU no entra en ningun gabinete: {g.Title}");
            Assert.True(psus.Any(p => Or0(p.PowerWatts) >= Or0(g.RecommendedPsuWatts)), $"GPU sin fuente suficiente: {g.Title}");
        });
    }

    [Fact]
    public void Agregar_RAM_DDR4_recomienda_solo_placas_DDR4_y_CPUs_que_la_soporten()
    {
        var ram = Catalog.Find("Vengeance LPX 16GB (2x8) DDR4");

        var placas = Catalog.Candidates(ComponentType.Motherboard, ram);
        var cpus = Catalog.Candidates(ComponentType.Cpu, ram);

        Assert.NotEmpty(placas);
        Assert.All(placas, m => Assert.Equal("DDR4", m.MemoryType, ignoreCase: true));
        Assert.NotEmpty(cpus);
        Assert.All(cpus, c => Assert.True(SpecValues.CsvContains(c.MemoryType, "DDR4"), c.Title));
        // Los AM5 (solo DDR5) quedan afuera; los LGA1700 duales entran.
        Assert.DoesNotContain(cpus, c => c.Socket == "AM5");
        Assert.Contains(cpus, c => c.Title.Contains("12400F", StringComparison.Ordinal));
    }
}
