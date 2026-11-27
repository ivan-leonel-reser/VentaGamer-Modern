using System.Globalization;
using System.Text.Json;
using VentaGamer.Infrastructure.Ai.Tools;

namespace VentaGamer.UnitTests.Ai;

/// <summary>
/// Lectura defensiva de argumentos del LLM bajo la cultura del servidor real (es-AR, donde la
/// coma es decimal): el bug A10 leia "1500.50" como 150050.
/// </summary>
public sealed class ToolArgsTests : IDisposable
{
    private readonly CultureInfo _culture = CultureInfo.CurrentCulture;
    private readonly CultureInfo _uiCulture = CultureInfo.CurrentUICulture;

    public ToolArgsTests()
    {
        CultureInfo.CurrentCulture = new CultureInfo("es-AR");
        CultureInfo.CurrentUICulture = new CultureInfo("es-AR");
    }

    public void Dispose()
    {
        CultureInfo.CurrentCulture = _culture;
        CultureInfo.CurrentUICulture = _uiCulture;
    }

    private static JsonElement Args(string json) => JsonDocument.Parse(json).RootElement.Clone();

    [Theory]
    [InlineData("1.500,50", 1500.50)]
    [InlineData("US$ 1500.50", 1500.50)]
    [InlineData("1500.50", 1500.50)]
    [InlineData("1500,50", 1500.50)]
    [InlineData("1,500.50", 1500.50)]
    [InlineData("USD 800", 800)]
    [InlineData(" 700 ", 700)]
    [InlineData("$1.200", 1200)]          // es-AR: punto de miles, sin decimales
    [InlineData("US$ 12.500.000", 12500000)]
    [InlineData("1.25", 1.25)]            // dos decimales: sigue siendo decimal
    public void Decimal_como_string_en_cualquier_formato(string raw, double esperado)
    {
        var value = ToolArgs.Decimal(Args($$"""{"presupuesto": "{{raw}}"}"""), "presupuesto");
        Assert.Equal((decimal)esperado, value);
    }

    [Fact]
    public void Decimal_como_numero_JSON()
    {
        Assert.Equal(1500.5m, ToolArgs.Decimal(Args("""{"presupuesto": 1500.5}"""), "presupuesto"));
        Assert.Equal(1200m, ToolArgs.Decimal(Args("""{"presupuesto": 1200}"""), "presupuesto"));
    }

    [Theory]
    [InlineData("""{"presupuesto": "mucho"}""")]
    [InlineData("""{"presupuesto": ""}""")]
    [InlineData("""{"presupuesto": null}""")]
    [InlineData("""{"presupuesto": true}""")]
    [InlineData("""{"otro": 1}""")]
    public void Decimal_invalido_o_ausente_es_null(string json) =>
        Assert.Null(ToolArgs.Decimal(Args(json), "presupuesto"));

    [Theory]
    [InlineData("[]")]
    [InlineData("\"texto\"")]
    [InlineData("42")]
    [InlineData("null")]
    public void ValueKind_no_objeto_no_tira(string json)
    {
        var el = Args(json);
        Assert.Null(ToolArgs.Decimal(el, "x"));
        Assert.Null(ToolArgs.Int(el, "x"));
        Assert.Null(ToolArgs.String(el, "x"));
        Assert.Empty(ToolArgs.StringArray(el, "x"));
        Assert.Empty(ToolArgs.IntArray(el, "x"));
    }

    [Fact]
    public void Int_acepta_numero_o_string()
    {
        Assert.Equal(12, ToolArgs.Int(Args("""{"n": 12}"""), "n"));
        Assert.Equal(12, ToolArgs.Int(Args("""{"n": " 12 "}"""), "n"));
        Assert.Null(ToolArgs.Int(Args("""{"n": "doce"}"""), "n"));
        Assert.Null(ToolArgs.Int(Args("""{"n": 1.5}"""), "n"));
    }

    [Fact]
    public void String_acepta_numero()
    {
        Assert.Equal("4060", ToolArgs.String(Args("""{"termino": 4060}"""), "termino"));
        Assert.Equal("rtx", ToolArgs.String(Args("""{"termino": "rtx"}"""), "termino"));
        Assert.Null(ToolArgs.String(Args("""{"termino": ["a"]}"""), "termino"));
    }

    [Fact]
    public void StringArray_acepta_array_o_csv_suelto()
    {
        Assert.Equal(["ryzen 5 5600", "rtx 4060"],
            ToolArgs.StringArray(Args("""{"ya_tengo": "ryzen 5 5600, rtx 4060"}"""), "ya_tengo"));
        Assert.Equal(["a", "7"], ToolArgs.StringArray(Args("""{"ya_tengo": ["a", "", 7]}"""), "ya_tengo"));
    }

    [Fact]
    public void IntArray_acepta_numeros_como_string_y_descarta_basura()
    {
        Assert.Equal([1, 2, 3], ToolArgs.IntArray(Args("""{"componentes": [1, "2", " 3 ", "x", 0, -5]}"""), "componentes"));
        Assert.Equal([4, 5], ToolArgs.IntArray(Args("""{"componentes": "4, 5, nada"}"""), "componentes"));
        Assert.Equal([9], ToolArgs.IntArray(Args("""{"componentes": 9}"""), "componentes"));
    }
}
