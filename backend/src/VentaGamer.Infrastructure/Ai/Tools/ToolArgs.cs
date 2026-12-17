using System.Globalization;
using System.Text.Json;

namespace VentaGamer.Infrastructure.Ai.Tools;

/// <summary>
/// Lectura defensiva de los argumentos que manda el LLM. Los modelos chicos a veces
/// mandan un string donde el schema pide un array, o numeros como texto: se acepta igual
/// en vez de fallar la tool y hacerle perder un round al bot.
/// </summary>
internal static class ToolArgs
{
    public static IReadOnlyList<string> StringArray(JsonElement args, string name)
    {
        if (args.ValueKind != JsonValueKind.Object || !args.TryGetProperty(name, out var el)) return Array.Empty<string>();

        return el.ValueKind switch
        {
            JsonValueKind.Array => el.EnumerateArray()
                .Select(x => x.ValueKind == JsonValueKind.String ? x.GetString() : x.ToString())
                .Where(x => !string.IsNullOrWhiteSpace(x))
                .Select(x => x!)
                .Take(15)
                .ToList(),

            // El modelo mando "ryzen 5 5600, rtx 4060" en vez de un array.
            JsonValueKind.String => (el.GetString() ?? "")
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Take(15)
                .ToList(),

            _ => Array.Empty<string>(),
        };
    }

    public static IReadOnlyList<int> IntArray(JsonElement args, string name)
    {
        if (args.ValueKind != JsonValueKind.Object || !args.TryGetProperty(name, out var el)) return Array.Empty<int>();

        if (el.ValueKind == JsonValueKind.Array)
        {
            return el.EnumerateArray()
                .Select(x => x.ValueKind == JsonValueKind.Number && x.TryGetInt32(out var n) ? n
                    : int.TryParse(x.ToString(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var m) ? m : 0)
                .Where(x => x > 0)
                .Take(30)
                .ToList();
        }

        if (el.ValueKind == JsonValueKind.String)
        {
            return (el.GetString() ?? "")
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Select(s => int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) ? n : 0)
                .Where(x => x > 0)
                .Take(30)
                .ToList();
        }

        if (el.ValueKind == JsonValueKind.Number && el.TryGetInt32(out var single) && single > 0)
            return new[] { single };

        return Array.Empty<int>();
    }

    /// <summary>Texto; si el modelo mando un numero ("query": 4060) se usa su representacion.</summary>
    public static string? String(JsonElement args, string name)
    {
        if (args.ValueKind != JsonValueKind.Object || !args.TryGetProperty(name, out var el)) return null;
        return el.ValueKind switch
        {
            JsonValueKind.String => el.GetString(),
            JsonValueKind.Number => el.GetRawText(),
            _ => null,
        };
    }

    /// <summary>
    /// Entero que puede venir como numero o como texto ("12"). <c>JsonElement.TryGetInt32</c> TIRA
    /// si el valor es un string, y los modelos chicos mandan muchos numeros entre comillas.
    /// </summary>
    public static int? Int(JsonElement args, string name)
    {
        if (args.ValueKind != JsonValueKind.Object || !args.TryGetProperty(name, out var el)) return null;
        if (el.ValueKind == JsonValueKind.Number && el.TryGetInt32(out var n)) return n;
        if (el.ValueKind == JsonValueKind.String
            && int.TryParse(el.GetString()?.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var m)) return m;
        return null;
    }

    /// <summary>
    /// Monto que puede venir como numero o texto. A10: antes se parseaba con la cultura del
    /// servidor; en es-AR "1500.50" se leia como 150050. Ahora: invariante ("1500.50"), y si
    /// solo trae coma se toma como decimal ("1500,50"). Se ignoran "$", "US$", "USD" y espacios.
    /// </summary>
    public static decimal? Decimal(JsonElement args, string name)
    {
        if (args.ValueKind != JsonValueKind.Object || !args.TryGetProperty(name, out var el)) return null;
        if (el.ValueKind == JsonValueKind.Number && el.TryGetDecimal(out var d)) return d;
        return el.ValueKind == JsonValueKind.String ? ParseAmount(el.GetString()) : null;
    }

    internal static decimal? ParseAmount(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var text = raw.Replace("US$", "", StringComparison.OrdinalIgnoreCase)
                      .Replace("USD", "", StringComparison.OrdinalIgnoreCase)
                      .Replace("$", "", StringComparison.Ordinal)
                      .Replace(" ", "", StringComparison.Ordinal)
                      .Trim();
        // "1.500,50" (es-AR) -> "1500.50"; "1500,50" -> "1500.50"; "1,500.50" (en) -> "1500.50"
        var lastDot = text.LastIndexOf('.');
        var lastComma = text.LastIndexOf(',');
        if (lastComma > lastDot)
            text = text.Replace(".", "", StringComparison.Ordinal).Replace(',', '.');
        else if (lastComma < 0 && IsThousandsGrouping(text, '.'))
            // "1.200" / "$1.200.000" sin coma: un precio no tiene 3 decimales, son miles (es-AR).
            text = text.Replace(".", "", StringComparison.Ordinal);
        else
            text = text.Replace(",", "", StringComparison.Ordinal);
        return decimal.TryParse(text, NumberStyles.Number, CultureInfo.InvariantCulture, out var value) ? value : null;
    }

    /// <summary>"1.200", "12.500.000": todos los grupos despues del primero tienen exactamente 3 digitos.</summary>
    private static bool IsThousandsGrouping(string text, char separator)
    {
        var parts = text.Split(separator);
        return parts.Length > 1
            && parts[0].Length is >= 1 and <= 3 && parts[0].All(char.IsAsciiDigit)
            && parts.Skip(1).All(g => g.Length == 3 && g.All(char.IsAsciiDigit));
    }
}
