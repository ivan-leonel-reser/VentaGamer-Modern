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
        if (!args.TryGetProperty(name, out var el)) return Array.Empty<string>();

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
        if (!args.TryGetProperty(name, out var el)) return Array.Empty<int>();

        if (el.ValueKind == JsonValueKind.Array)
        {
            return el.EnumerateArray()
                .Select(x => x.ValueKind == JsonValueKind.Number && x.TryGetInt32(out var n) ? n
                    : int.TryParse(x.ToString(), out var m) ? m : 0)
                .Where(x => x > 0)
                .Take(30)
                .ToList();
        }

        if (el.ValueKind == JsonValueKind.String)
        {
            return (el.GetString() ?? "")
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Select(s => int.TryParse(s, out var n) ? n : 0)
                .Where(x => x > 0)
                .Take(30)
                .ToList();
        }

        if (el.ValueKind == JsonValueKind.Number && el.TryGetInt32(out var single) && single > 0)
            return new[] { single };

        return Array.Empty<int>();
    }

    public static string? String(JsonElement args, string name) =>
        args.TryGetProperty(name, out var el) && el.ValueKind == JsonValueKind.String ? el.GetString() : null;

    public static decimal? Decimal(JsonElement args, string name)
    {
        if (!args.TryGetProperty(name, out var el)) return null;
        if (el.ValueKind == JsonValueKind.Number && el.TryGetDecimal(out var d)) return d;
        if (el.ValueKind == JsonValueKind.String && decimal.TryParse(el.GetString(), out var s)) return s;
        return null;
    }
}
