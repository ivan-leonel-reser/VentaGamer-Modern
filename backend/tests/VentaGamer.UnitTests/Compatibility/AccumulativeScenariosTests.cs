namespace VentaGamer.UnitTests.Compatibility;

/// <summary>
/// Port 1:1 de los escenarios de docs/validar_acumulativo.py (la spec ejecutable del motor).
/// Cada escenario: carrito -> tipo pedido -> lo que TIENE que aparecer (si) y lo que NO.
/// </summary>
public class AccumulativeScenariosTests
{
    public static TheoryData<string, string[], ComponentType, string[], string[]> Escenarios => new()
    {
        {
            "LGA1700 (i5-13600KF) + RAM DDR5 -> motherboards",
            ["i5-13600KF", "Vengeance 32GB (2x16) DDR5"], ComponentType.Motherboard,
            ["B760 TOMAHAWK", "Z790-A"],
            ["B660M-A DDR4", "B760-PLUS WIFI D4", "B550", "B650", "X670E", "B450"]
        },
        {
            "Mismo CPU LGA1700 pero RAM DDR4 -> solo mothers DDR4",
            ["i5-13600KF", "Vengeance LPX 16GB (2x8) DDR4"], ComponentType.Motherboard,
            ["B660M-A DDR4", "B760-PLUS WIFI D4"],
            ["B760 TOMAHAWK", "Z790-A", "B550", "B650"]
        },
        {
            "Solo RAM DDR5 -> CPU que la soporten",
            ["Vengeance 32GB (2x16) DDR5"], ComponentType.Cpu,
            ["7600", "7800X3D", "7950X", "12400F", "13600KF"],
            ["Ryzen 5 5600", "5700X3D"]
        },
        {
            "Mother AM5 elegida -> RAM solo DDR5",
            ["TUF GAMING B650-PLUS"], ComponentType.Ram,
            ["DDR5"],
            ["DDR4"]
        },
        {
            "Gabinete Mini-ITX NR200P (max 330mm) -> GPU que entren",
            ["NR200P"], ComponentType.Gpu,
            ["RTX 4060", "RX 7600", "RX 7800 XT"],
            ["4070 Ti SUPER", "4080 SUPER", "4090"]
        },
        {
            "BIDIRECCIONAL: RTX 4090 (358mm) ya en el carrito -> gabinetes que la banquen",
            ["B550M-ITX", "RTX 4090"], ComponentType.Case,
            ["Meshify 2", "LANCOOL 216"],
            ["Versa H17", "NR200P"]
        },
        {
            "BIDIRECCIONAL: Noctua NH-D15 (165mm) -> gabinetes con despeje suficiente",
            ["NH-D15"], ComponentType.Case,
            ["Meshify 2", "LANCOOL 216", "Corsair 4000D", "H5 Flow"],
            ["Versa H17", "Q300L", "NR200P"]
        },
        {
            "Fuente de 550W ya elegida + i9-14900K -> GPU que no la superen",
            ["i9-14900K", "CV550"], ComponentType.Gpu,
            [],
            ["4090", "4080 SUPER", "7900 XTX", "4070 Ti SUPER"]
        },
        {
            "Cooler para Ryzen 9 7950X (170W) en gabinete NR200P (155mm)",
            ["Ryzen 9 7950X", "NR200P"], ComponentType.Cooler,
            ["Liquid Freezer", "iCUE H150i", "Peerless Assassin"],
            ["NH-D15", "NH-L9i", "Pure Rock 2", "Hyper 212"]
        },
    };

    [Theory]
    [MemberData(nameof(Escenarios))]
    public void Escenario_devuelve_solo_lo_compatible(
        string nombre, string[] carrito, ComponentType pedir, string[] si, string[] no)
    {
        var cart = carrito.Select(Catalog.Find).ToArray();
        var candidatos = Catalog.Candidates(pedir, cart);

        foreach (var esperado in si)
            Assert.True(Catalog.AnyTitleContains(candidatos, esperado), $"{nombre}: falta '{esperado}'");
        foreach (var prohibido in no)
            Assert.False(Catalog.AnyTitleContains(candidatos, prohibido), $"{nombre}: sobra '{prohibido}'");
    }

    [Theory]
    [InlineData("Ryzen 5 7600", "Vengeance LPX 16GB (2x8) DDR4")]   // AM5/DDR5 + RAM DDR4
    [InlineData("NR200P", "RTX 4090")]                              // 358mm en un gabinete de 330mm
    public void Carrito_contradictorio_reporta_conflicto(string a, string b)
    {
        var profile = CompatibilityProfile.From([Catalog.Find(a), Catalog.Find(b)]);
        Assert.NotEmpty(profile.Conflicts);
    }

    [Fact]
    public void Acumulativo_LGA1700_y_DDR5_exige_las_dos_condiciones_a_la_vez()
    {
        var cpu = Catalog.Find("i5-13600KF");
        var ram = Catalog.Find("Vengeance 32GB (2x16) DDR5");

        var placas = Catalog.Candidates(ComponentType.Motherboard, cpu, ram);

        Assert.NotEmpty(placas);
        Assert.All(placas, p =>
        {
            Assert.Equal("LGA1700", p.Socket, ignoreCase: true);
            Assert.Equal("DDR5", p.MemoryType, ignoreCase: true);
        });
        // Y es estrictamente mas chico que filtrar por una sola de las condiciones.
        Assert.True(placas.Count < Catalog.Candidates(ComponentType.Motherboard, cpu).Count);
        Assert.True(placas.Count < Catalog.Candidates(ComponentType.Motherboard, ram).Count);
    }
}
