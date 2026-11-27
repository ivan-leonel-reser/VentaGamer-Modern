namespace VentaGamer.UnitTests.Compatibility;

/// <summary>
/// Greedy con reparacion: para cada caso de uso y presupuesto tiene que devolver una build
/// COMPLETA (no le falta nada para arrancar), COMPATIBLE (ninguna regla Incompatible) y que
/// NO se pase del presupuesto.
/// </summary>
public class BuildPlannerTests
{
    public static TheoryData<string, int> Casos()
    {
        var data = new TheoryData<string, int>();
        foreach (var uso in BudgetProfiles.UseCases)
            foreach (var presupuesto in new[] { 700, 1200, 2500 })
                data.Add(uso, presupuesto);
        return data;
    }

    [Theory]
    [MemberData(nameof(Casos))]
    public void Plan_devuelve_build_completa_compatible_y_dentro_del_presupuesto(string uso, int presupuesto)
    {
        var plan = BudgetProfiles.Resolve(uso);

        var result = BuildPlanner.Plan(Catalog.All, [], presupuesto, plan);
        var build = result.Chosen.Values.ToList();

        Assert.True(result.Failed is null, $"{uso} ${presupuesto}: fallo en {result.Failed} ({string.Join(" | ", result.Notes)})");
        AssertBuildValida(build, presupuesto, $"{uso} ${presupuesto}");
    }

    [Theory]
    [InlineData(800, "gaming1080")]
    [InlineData(2000, "gaming1440")]
    [InlineData(2800, "gaming4k")]
    [InlineData(600, "oficina")] // sin GPU: el CPU tiene que traer graficos integrados (R14)
    public void Presupuestos_de_validar_compat_tambien_dan_build(int presupuesto, string uso)
    {
        var result = BuildPlanner.Plan(Catalog.All, [], presupuesto, BudgetProfiles.Resolve(uso));
        Assert.Null(result.Failed);
        AssertBuildValida(result.Chosen.Values.ToList(), presupuesto, $"{uso} ${presupuesto}");

        if (uso == "oficina")
        {
            Assert.DoesNotContain(result.Chosen.Values, c => c.ComponentType == ComponentType.Gpu);
            Assert.True(result.Chosen[ComponentType.Cpu].HasIntegratedGraphics);
        }
    }

    [Fact]
    public void Respeta_lo_que_el_usuario_ya_tiene()
    {
        var gpu = Catalog.Find("RTX 4070 SUPER");
        var result = BuildPlanner.Plan(Catalog.All, [gpu], 1500, BudgetProfiles.Resolve("gaming1440"));

        Assert.Null(result.Failed);
        Assert.False(result.Chosen.ContainsKey(ComponentType.Gpu), "no tiene que comprar otra GPU");
        var full = result.Chosen.Values.Append(gpu).ToList();
        var profile = CompatibilityProfile.From(full);
        Assert.DoesNotContain(CompatibilityRules.Evaluate(full, profile), f => f.Severity == CompatibilitySeverity.Incompatible);
        Assert.True(result.Chosen.Values.Sum(c => c.Price) <= 1500);
    }

    internal static void AssertBuildValida(IReadOnlyList<ComponentSnapshot> build, decimal presupuesto, string caso)
    {
        var total = build.Sum(c => c.Price);
        Assert.True(total <= presupuesto, $"{caso}: se paso del presupuesto (${total})");

        var faltan = CompatibilityRules.MissingTypes(build);
        Assert.True(faltan.Count == 0, $"{caso}: build incompleta, faltan {string.Join(", ", faltan)}");

        var profile = CompatibilityProfile.From(build);
        Assert.True(profile.Conflicts.Count == 0, $"{caso}: conflictos {string.Join(" | ", profile.Conflicts)}");
        var incompatibles = CompatibilityRules.Evaluate(build, profile)
            .Where(f => f.Severity == CompatibilitySeverity.Incompatible).ToList();
        Assert.True(incompatibles.Count == 0, $"{caso}: {string.Join(" | ", incompatibles.Select(f => f.Message))}");
    }
}
