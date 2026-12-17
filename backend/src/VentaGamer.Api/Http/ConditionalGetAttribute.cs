using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.Options;

namespace VentaGamer.Api.Http;

/// <summary>
/// GET condicional (U4, restriccion "cacheable" de REST): calcula un ETag debil a partir del JSON
/// de la respuesta y, si el cliente manda el mismo en <c>If-None-Match</c>, responde 304 sin
/// cuerpo. Con <c>Cache-Control: no-cache</c> el navegador revalida siempre pero no vuelve a bajar
/// el catalogo si no cambio. El JSON se serializa una sola vez (es el mismo que se envia).
/// </summary>
[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class)]
public sealed class ConditionalGetAttribute : Attribute, IAsyncResultFilter
{
    public async Task OnResultExecutionAsync(ResultExecutingContext context, ResultExecutionDelegate next)
    {
        var http = context.HttpContext;
        if (HttpMethods.IsGet(http.Request.Method)
            && context.Result is ObjectResult { Value: not null } result
            && (result.StatusCode ?? StatusCodes.Status200OK) == StatusCodes.Status200OK)
        {
            var json = http.RequestServices.GetRequiredService<IOptions<JsonOptions>>().Value.JsonSerializerOptions;
            var bytes = JsonSerializer.SerializeToUtf8Bytes(result.Value, result.DeclaredType ?? result.Value.GetType(), json);
            var tag = Convert.ToHexString(SHA256.HashData(bytes).AsSpan(0, 16));
            var etag = $"W/\"{tag}\"";

            http.Response.Headers.ETag = etag;
            http.Response.Headers.CacheControl = "no-cache";

            context.Result = Matches(http.Request.Headers.IfNoneMatch, tag)
                ? new StatusCodeResult(StatusCodes.Status304NotModified)
                : new FileContentResult(bytes, "application/json; charset=utf-8");
        }
        await next();
    }

    /// <summary>Comparacion debil (RFC 9110 §13.1.2): ignora "W/"; acepta listas y "*".</summary>
    internal static bool Matches(Microsoft.Extensions.Primitives.StringValues ifNoneMatch, string tag)
    {
        foreach (var header in ifNoneMatch)
        {
            if (header is null) continue;
            foreach (var raw in header.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
            {
                if (raw == "*") return true;
                var value = raw.StartsWith("W/", StringComparison.Ordinal) ? raw[2..] : raw;
                if (value.Trim('"') == tag) return true;
            }
        }
        return false;
    }
}
