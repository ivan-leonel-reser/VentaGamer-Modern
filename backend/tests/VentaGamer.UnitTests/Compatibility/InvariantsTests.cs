namespace VentaGamer.UnitTests.Compatibility;

/// <summary>Las invariantes del motor que no se pueden romper (ver CLAUDE.md y CompatibilityProfile).</summary>
public class InvariantsTests
{
    [Fact]
    public void Bidireccional_la_GPU_elegida_impone_piso_al_gabinete()
    {
        var gpu = Catalog.Find("RTX 4090");
        var gabinetes = Catalog.Candidates(ComponentType.Case, gpu);

        Assert.NotEmpty(gabinetes);
        Assert.All(gabinetes, c => Assert.True(c.MaxGpuLengthMm >= gpu.LengthMm, $"{c.Title} admite {c.MaxGpuLengthMm}mm < {gpu.LengthMm}mm"));
        // Y en el sentido directo: el gabinete limita la GPU.
        var nr200 = Catalog.Find("NR200P");
        Assert.All(Catalog.Candidates(ComponentType.Gpu, nr200), g => Assert.True(g.LengthMm <= nr200.MaxGpuLengthMm));
    }

    [Fact]
    public void CPU_dual_DDR4_DDR5_no_fija_el_tipo_de_memoria()
    {
        var cpu = Catalog.Find("i5-12400F");
        Assert.Equal(2, SpecValues.Csv(cpu.MemoryType).Count);

        var profile = CompatibilityProfile.From([cpu]);
        Assert.Null(profile.MemoryType);

        var rams = Catalog.Candidates(ComponentType.Ram, cpu);
        Assert.Contains(rams, r => r.MemoryType == "DDR4");
        Assert.Contains(rams, r => r.MemoryType == "DDR5");

        var placas = Catalog.Candidates(ComponentType.Motherboard, cpu);
        Assert.Contains(placas, m => m.MemoryType == "DDR4");
        Assert.Contains(placas, m => m.MemoryType == "DDR5");
        Assert.All(placas, m => Assert.Equal("LGA1700", m.Socket));
    }

    [Fact]
    public void Cooler_elegido_restringe_el_CPU_por_socket_y_TDP()
    {
        // NH-L9i: LGA1700/LGA1200 y 95W. Afuera los AMD y los Intel de 125W.
        var cooler = Catalog.Find("NH-L9i");
        var cpus = Catalog.Candidates(ComponentType.Cpu, cooler);

        Assert.Contains(cpus, c => c.Title.Contains("12400F", StringComparison.Ordinal));
        Assert.DoesNotContain(cpus, c => c.Title.Contains("13600KF", StringComparison.Ordinal));
        Assert.DoesNotContain(cpus, c => c.Socket is "AM4" or "AM5");

        // Y como propiedad general, para TODOS los coolers del catalogo.
        foreach (var co in Catalog.OfType(ComponentType.Cooler))
        {
            var profile = CompatibilityProfile.From([co]);
            foreach (var cpu in Catalog.OfType(ComponentType.Cpu))
            {
                var esperado = SpecValues.CsvContains(co.SupportedSockets, cpu.Socket)
                               && (cpu.TdpWatts ?? 0) <= (co.CoolerTdpRating ?? 0);
                Assert.True(esperado == profile.Satisfies(cpu), $"{co.Title} vs {cpu.Title}");
            }
        }
    }

    [Fact]
    public void Multi_GPU_suma_el_TDP_de_todas_las_placas()
    {
        var cpu = Catalog.Find("i9-14900K");
        var g1 = Catalog.Find("RTX 4090");
        var g2 = Catalog.Find("RX 7900 XTX");

        var profile = CompatibilityProfile.From([cpu, g1, g2]);

        Assert.Equal(g1.TdpWatts!.Value + g2.TdpWatts!.Value, profile.GpuTdpWatts);
        Assert.Equal(cpu.TdpWatts!.Value + profile.GpuTdpWatts + CompatibilityProfile.ConsumoPlataformaWatts, profile.EstimatedDrawWatts);
        Assert.Equal((int)(profile.EstimatedDrawWatts * CompatibilityProfile.MargenPsu), profile.RequiredPsuWatts);

        // Una fuente que alcanzaria para una sola GPU ya no sirve con las dos.
        var unaSola = CompatibilityProfile.From([cpu, g1]);
        Assert.Contains(Catalog.OfType(ComponentType.PowerSupply), p => unaSola.Satisfies(p) && !profile.Satisfies(p));
        Assert.All(Catalog.OfType(ComponentType.PowerSupply).Where(profile.Satisfies),
            p => Assert.True(p.PowerWatts >= profile.RequiredPsuWatts));
    }

    [Fact]
    public void Multi_GPU_la_fuente_elegida_considera_la_GPU_que_ya_esta()
    {
        var cpu = Catalog.Find("i5-12400F");
        var g1 = Catalog.Find("RTX 4070 SUPER");
        var psu = Catalog.OfType(ComponentType.PowerSupply)
            .Where(p => CompatibilityProfile.From([cpu, g1]).Satisfies(p))
            .OrderBy(p => p.PowerWatts).First();

        var conFuente = CompatibilityProfile.From([cpu, g1, psu]);
        var sinPrimera = CompatibilityProfile.From([cpu, psu]);
        // Hay al menos una GPU que entraria sola con esa fuente, pero no sumada a la que ya esta.
        Assert.Contains(Catalog.OfType(ComponentType.Gpu), g => sinPrimera.Satisfies(g) && !conFuente.Satisfies(g));
    }

    [Theory]
    [InlineData("Q300L", true)]      // 360mm para 358mm: entra por 2mm
    [InlineData("H5 Flow", true)]    // 365mm: entra por 7mm
    [InlineData("LANCOOL 216", false)] // 392mm: sobra
    public void Holgura_R16_avisa_cuando_la_GPU_entra_justa(string gabinete, bool avisa)
    {
        var gpu = Catalog.Find("RTX 4090");
        var box = Catalog.Find(gabinete);

        var profile = CompatibilityProfile.From([gpu]);
        Assert.True(profile.Satisfies(box), "entra igual: la holgura no bloquea");
        var avisos = profile.Clearance(box);
        Assert.Equal(avisa, avisos.Count > 0);

        var build = new[] { gpu, box };
        var findings = CompatibilityRules.Evaluate(build, CompatibilityProfile.From(build));
        var r16 = findings.Where(f => f.Code == CompatibilityRuleCode.R16).ToList();
        Assert.Equal(avisa, r16.Count > 0);
        Assert.All(r16, f => Assert.Equal(CompatibilitySeverity.Advertencia, f.Severity));
    }

    [Fact]
    public void Reglas_marcan_incompatible_socket_y_memoria_cruzados()
    {
        var build = new[] { Catalog.Find("Ryzen 5 7600"), Catalog.Find("B550"), Catalog.Find("Vengeance LPX 16GB (2x8) DDR4") };
        var findings = CompatibilityRules.Evaluate(build, CompatibilityProfile.From(build));

        Assert.Contains(findings, f => f.Code == CompatibilityRuleCode.R1 && f.Severity == CompatibilitySeverity.Incompatible);
    }
}
