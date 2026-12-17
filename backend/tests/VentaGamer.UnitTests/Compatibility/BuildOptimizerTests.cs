namespace VentaGamer.UnitTests.Compatibility;

/// <summary>Optimizador exacto (branch and bound paralelo): determinismo, diversidad y calidad.</summary>
public class BuildOptimizerTests
{
    private static string Key(OptimizedBuild b) => string.Join(',', b.Chosen.Select(c => c.ProductId).Order());

    [Theory]
    [InlineData("gaming1080", 1200)]
    [InlineData("oficina", 700)]
    [InlineData("edicion", 2500)]
    public void Mismo_top3_con_1_y_con_8_workers(string uso, int presupuesto)
    {
        var plan = BudgetProfiles.Resolve(uso);

        var seq = BuildOptimizer.Optimize(Catalog.All, [], presupuesto, plan, top: 3, maxDegreeOfParallelism: 1,
            ct: TestContext.Current.CancellationToken);
        var par = BuildOptimizer.Optimize(Catalog.All, [], presupuesto, plan, top: 3, maxDegreeOfParallelism: 8,
            ct: TestContext.Current.CancellationToken);

        Assert.True(seq.Stats.Exhaustive, "la corrida secuencial no deberia truncarse con el catalogo de 85");
        Assert.True(par.Stats.Exhaustive);
        Assert.NotEmpty(seq.Top);
        Assert.Equal(seq.Top.Select(Key), par.Top.Select(Key));
        Assert.Equal(seq.Top.Select(b => b.Score), par.Top.Select(b => b.Score));
    }

    [Theory]
    [InlineData("gaming1080", 1200)]
    [InlineData("gaming4k", 2500)]
    [InlineData("streaming", 1200)]
    public void Top_k_son_distintos_en_al_menos_2_componentes(string uso, int presupuesto)
    {
        var result = BuildOptimizer.Optimize(Catalog.All, [], presupuesto, BudgetProfiles.Resolve(uso), top: 3,
            ct: TestContext.Current.CancellationToken);

        Assert.Equal(3, result.Top.Count);
        for (var i = 0; i < result.Top.Count; i++)
            for (var j = i + 1; j < result.Top.Count; j++)
            {
                var a = result.Top[i].Chosen.Select(c => c.ProductId).ToHashSet();
                var b = result.Top[j].Chosen.Select(c => c.ProductId);
                Assert.True(b.Count(id => !a.Contains(id)) >= 2, $"#{i + 1} y #{j + 1} difieren en menos de 2 componentes");
            }
        // Ordenados de mejor a peor.
        Assert.Equal(result.Top.Select(b => b.Score).OrderDescending(), result.Top.Select(b => b.Score));
    }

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
    public void El_mejor_supera_o_iguala_al_greedy_y_respeta_presupuesto(string uso, int presupuesto)
    {
        var plan = BudgetProfiles.Resolve(uso);
        var result = BuildOptimizer.Optimize(Catalog.All, [], presupuesto, plan, top: 3,
            ct: TestContext.Current.CancellationToken);
        var greedy = BuildPlanner.Plan(Catalog.All, [], presupuesto, plan);

        Assert.NotEmpty(result.Top);
        foreach (var b in result.Top)
        {
            Assert.True(b.Cost <= presupuesto, $"{uso} ${presupuesto}: costo {b.Cost}");
            Assert.Equal(b.Chosen.Sum(c => c.Price), b.Cost);
            Assert.Equal(BuildOptimizer.Score(plan, b.Chosen), b.Score, 9);
            BuildPlannerTests.AssertBuildValida(b.Chosen, presupuesto, $"opt {uso} ${presupuesto}");
        }

        if (greedy.Failed is null)
        {
            var greedyScore = BuildOptimizer.Score(plan, greedy.Chosen.Values);
            Assert.True(result.Top[0].Score >= greedyScore - 1e-9,
                $"{uso} ${presupuesto}: optimo {result.Top[0].Score} < greedy {greedyScore}");
        }
    }
}
