using System.Globalization;
using System.Text;
using Microsoft.EntityFrameworkCore;
using VentaGamer.Application.Compatibility;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Compatibility;

/// <summary>
/// Traduce texto libre del usuario ("tengo un ryzen 5 5600") a productos del catalogo.
///
/// Estrategia en dos pasos:
/// 1) Prefiltro en SQL con LIKE sobre Title/Brand/Model (la collation por defecto de
///    SQL Server es case- y accent-insensitive, asi que "Ryzen" matchea "ryzen").
/// 2) Scoring en memoria por tokens: tolera orden distinto, palabras de mas ("tengo un...")
///    y falta de acentos. Es barato porque el catalogo de componentes es chico.
///
/// Si no encuentra nada devuelve Found=false con un mensaje claro: el bot NO debe inventar.
/// </summary>
public class ComponentResolver : IComponentResolver
{
    private readonly AppDbContext _db;

    public ComponentResolver(AppDbContext db) => _db = db;

    private const double MinScore = 0.55;

    private static readonly HashSet<string> StopWords = new(StringComparer.Ordinal)
    {
        "tengo", "tenes", "tiene", "tengo_un", "un", "una", "unos", "unas", "el", "la", "los", "las",
        "de", "del", "mi", "mis", "y", "con", "es", "son", "que", "quiero", "para", "por", "ya",
        "me", "se", "lo", "al", "en", "compre", "comprar", "usar", "uso", "tenia", "tendria",
    };

    public async Task<ComponentMatchDto> ResolveAsync(string text, CancellationToken ct = default)
    {
        var raw = text?.Trim() ?? "";
        var tokens = Tokenize(raw);

        if (tokens.Count == 0)
            return new ComponentMatchDto(raw, false, null, null, null, null, null, 0,
                "No entendi que componente es. Decime la marca y el modelo (ej: 'Ryzen 5 5600').");

        // 1) Prefiltro SQL: el token mas largo suele ser el discriminante (5600, B550, 4070).
        var anchor = tokens.OrderByDescending(t => t.Length).First();
        var like = $"%{anchor}%";

        var rows = await _db.ProductSpecs.AsNoTracking()
            .Include(s => s.Product)
            .Where(s => s.Product.IsActive
                        && (EF.Functions.Like(s.Product.Title, like)
                            || EF.Functions.Like(s.Brand, like)
                            || EF.Functions.Like(s.Model, like)))
            .Take(60)
            .ToListAsync(ct);

        // 2) Fallback: si el LIKE no pesco nada, se puntea contra todo el catalogo de componentes.
        if (rows.Count == 0)
        {
            rows = await _db.ProductSpecs.AsNoTracking()
                .Include(s => s.Product)
                .Where(s => s.Product.IsActive)
                .Take(300)
                .ToListAsync(ct);
        }

        var best = rows
            .Select(s => new { Spec = s, Score = Score(tokens, $"{s.Product.Title} {s.Brand} {s.Model}") })
            .Where(x => x.Score >= MinScore)
            .OrderByDescending(x => x.Score)
            .ThenBy(x => x.Spec.Product.Title.Length)
            .FirstOrDefault();

        if (best is null)
            return new ComponentMatchDto(raw, false, null, null, null, null, null, 0,
                $"No encontre '{raw}' en el catalogo. Puedo trabajar con lo que si tenemos: pedime que busque por tipo de componente.");

        var p = best.Spec.Product;
        return new ComponentMatchDto(
            raw, true, p.Id, p.Title, best.Spec.ComponentType.ToString(), p.Price, p.Stock,
            Math.Round(best.Score, 2), $"Encontre '{p.Title}' (id {p.Id})");
    }

    public async Task<IReadOnlyList<ComponentMatchDto>> ResolveManyAsync(
        IEnumerable<string> texts, CancellationToken ct = default)
    {
        var result = new List<ComponentMatchDto>();
        foreach (var t in texts.Where(x => !string.IsNullOrWhiteSpace(x)).Take(12))
            result.Add(await ResolveAsync(t, ct));
        return result;
    }

    // ------------------------------------------------------------------

    /// <summary>Minusculas, sin acentos, sin puntuacion, espacios colapsados.</summary>
    public static string Normalize(string value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "";

        var decomposed = value.ToLowerInvariant().Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(decomposed.Length);

        foreach (var c in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark) continue;
            if (char.IsLetterOrDigit(c)) sb.Append(c);
            else sb.Append(' ');
        }

        return string.Join(' ', sb.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries));
    }

    /// <summary>Publico para poder verificar el matching sin base de datos.</summary>
    public static List<string> Tokenize(string value) =>
        Normalize(value)
            .Split(' ', StringSplitOptions.RemoveEmptyEntries)
            .Where(t => !StopWords.Contains(t))
            .ToList();

    /// <summary>
    /// Mezcla de coincidencia por substring (tolerante) y por token exacto (precisa).
    /// El termino exacto es el que desempata "5600" contra "5600G".
    /// </summary>
    public static double Score(IReadOnlyList<string> tokens, string haystack)
    {
        var norm = Normalize(haystack);
        var hayTokens = norm.Split(' ', StringSplitOptions.RemoveEmptyEntries).ToHashSet(StringComparer.Ordinal);

        double totalWeight = 0, substring = 0, exact = 0;

        foreach (var t in tokens)
        {
            var w = Math.Max(1, t.Length);
            totalWeight += w;
            if (norm.Contains(t, StringComparison.Ordinal)) substring += w;
            if (hayTokens.Contains(t)) exact += w;
        }

        if (totalWeight == 0) return 0;
        return 0.7 * (substring / totalWeight) + 0.3 * (exact / totalWeight);
    }
}
