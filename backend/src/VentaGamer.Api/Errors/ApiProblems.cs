using System.Diagnostics;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using VentaGamer.Application.Common;

namespace VentaGamer.Api.Errors;

/// <summary>
/// Etapa 13 (C1): TODOS los errores de la API salen como ProblemDetails (RFC 9457,
/// <c>application/problem+json</c>) con la misma forma:
/// <code>{ type, title, status, detail, instance, error: "codigo_maquina", traceId, ...extensiones }</code>
/// Antes cada controller armaba su propio <c>{ error, message }</c> y los 401/403/404/429 salian
/// sin cuerpo. El campo <c>error</c> se mantiene para que el frontend siga traduciendo por codigo.
/// </summary>
public static class ApiProblems
{
    public const string ErrorCodeKey = "error";

    public static string TypeFor(string code) => $"urn:ventagamer:error:{code}";

    public static int ToStatus(ProblemKind kind) => kind switch
    {
        ProblemKind.Validation => StatusCodes.Status400BadRequest,
        ProblemKind.Unauthorized => StatusCodes.Status401Unauthorized,
        ProblemKind.Forbidden => StatusCodes.Status403Forbidden,
        ProblemKind.NotFound => StatusCodes.Status404NotFound,
        ProblemKind.Conflict => StatusCodes.Status409Conflict,
        ProblemKind.Locked => StatusCodes.Status423Locked,
        ProblemKind.PreconditionFailed => StatusCodes.Status412PreconditionFailed,
        ProblemKind.PreconditionRequired => StatusCodes.Status428PreconditionRequired,
        ProblemKind.UnprocessableEntity => StatusCodes.Status422UnprocessableEntity,
        ProblemKind.TooManyRequests => StatusCodes.Status429TooManyRequests,
        ProblemKind.ServiceUnavailable => StatusCodes.Status503ServiceUnavailable,
        _ => StatusCodes.Status500InternalServerError,
    };

    public static string DefaultCodeFor(int status) => status switch
    {
        400 => "invalido",
        401 => "no_autenticado",
        403 => "sin_permiso",
        404 => "no_encontrado",
        405 => "metodo_no_permitido",
        406 => "formato_no_aceptado",
        409 => "conflicto",
        412 => "precondicion_fallida",
        413 => "solicitud_muy_grande",
        415 => "tipo_no_soportado",
        422 => "no_procesable",
        428 => "precondicion_requerida",
        429 => "demasiadas_solicitudes",
        503 => "no_disponible",
        _ => status >= 500 ? "error_interno" : "error",
    };

    public static string TitleFor(int status) => status switch
    {
        400 => "Solicitud invalida",
        401 => "Hace falta iniciar sesion",
        403 => "No tenes permiso para esta accion",
        404 => "No encontrado",
        405 => "Metodo no permitido",
        409 => "Conflicto con el estado actual",
        412 => "La version que tenes ya no es la vigente",
        413 => "La solicitud es demasiado grande",
        415 => "Tipo de contenido no soportado",
        422 => "No se pudo procesar",
        423 => "Recurso bloqueado",
        428 => "Falta una precondicion",
        429 => "Demasiadas solicitudes",
        503 => "Servicio no disponible",
        _ => status >= 500 ? "Error interno" : "Error",
    };

    /// <summary>Completa cualquier ProblemDetails (propio, de [ApiController] o de StatusCodePages).</summary>
    public static void Customize(ProblemDetailsContext ctx)
    {
        var pd = ctx.ProblemDetails;
        var status = pd.Status ?? ctx.HttpContext.Response.StatusCode;
        pd.Status = status;

        if (!pd.Extensions.TryGetValue(ErrorCodeKey, out var code) || code is not string { Length: > 0 })
        {
            code = DefaultCodeFor(status);
            pd.Extensions[ErrorCodeKey] = code;
        }

        pd.Type = pd.Type is null || pd.Type.StartsWith("https://tools.ietf.org", StringComparison.Ordinal)
            ? TypeFor((string)code!)
            : pd.Type;
        // Los titulos por defecto del framework vienen en ingles ("Unauthorized", "One or more
        // validation errors occurred."): se reemplazan por los propios en espanol.
        if (pd.Title is null || pd.Title == ReasonPhrases.GetReasonPhrase(status))
            pd.Title = TitleFor(status);
        else if (pd.Title is "One or more validation errors occurred.")
            pd.Title = "Hay datos inválidos";
        pd.Instance ??= $"{ctx.HttpContext.Request.Method} {ctx.HttpContext.Request.Path}";

        // Las claves de "errors" salen con el nombre JSON (camelCase), igual que los campos que
        // manda el frontend: "Password" -> "password", "Items[0].Quantity" -> "items[0].quantity".
        if (pd is HttpValidationProblemDetails validation && validation.Errors.Count > 0)
        {
            var camel = validation.Errors.ToDictionary(kv => ToCamelPath(kv.Key), kv => kv.Value);
            validation.Errors.Clear();
            foreach (var (k, v) in camel) validation.Errors[k] = v;
        }
        pd.Extensions["traceId"] = Activity.Current?.Id ?? ctx.HttpContext.TraceIdentifier;
    }

    private static string ToCamelPath(string key) => string.Join('.', key.Split('.')
        .Select(part => part.Length == 0 ? part : char.ToLowerInvariant(part[0]) + part[1..]));

    /// <summary>Escribe un ProblemDetails a mano (rate limiter, filtros, middlewares).</summary>
    public static Task WriteAsync(HttpContext http, int status, string code, string detail,
        IReadOnlyDictionary<string, object?>? extensions = null)
    {
        var problems = http.RequestServices.GetRequiredService<IProblemDetailsService>();
        http.Response.StatusCode = status;
        var pd = new ProblemDetails { Status = status, Detail = detail, Type = TypeFor(code), Title = TitleFor(status) };
        pd.Extensions[ErrorCodeKey] = code;
        if (extensions is not null)
            foreach (var (k, v) in extensions) pd.Extensions[k] = v;
        return problems.WriteAsync(new ProblemDetailsContext { HttpContext = http, ProblemDetails = pd }).AsTask();
    }
}

public static class ControllerProblemExtensions
{
    /// <summary>
    /// ProblemDetails para devolver desde una accion sin lanzar (cuando hay que conservar headers
    /// de la respuesta, ej. borrar una cookie: el manejador de excepciones limpia la respuesta).
    /// </summary>
    public static ObjectResult AppProblem(this ControllerBase controller, AppException ex)
    {
        var status = ApiProblems.ToStatus(ex.Kind);
        var pd = controller.ProblemDetailsFactory.CreateProblemDetails(controller.HttpContext, status,
            ApiProblems.TitleFor(status), ApiProblems.TypeFor(ex.Code), ex.Message);
        pd.Extensions[ApiProblems.ErrorCodeKey] = ex.Code;
        foreach (var (k, v) in ex.Extensions) pd.Extensions[k] = v;
        return new ObjectResult(pd) { StatusCode = status, ContentTypes = { "application/problem+json" } };
    }
}

/// <summary>Traduce excepciones a ProblemDetails. Nunca expone <c>ex.Message</c> de errores no esperados.</summary>
internal sealed class GlobalExceptionHandler : IExceptionHandler
{
    private static readonly IReadOnlyDictionary<string, object?> NoExtensions = new Dictionary<string, object?>();

    private readonly IProblemDetailsService _problems;
    private readonly ILogger<GlobalExceptionHandler> _log;

    public GlobalExceptionHandler(IProblemDetailsService problems, ILogger<GlobalExceptionHandler> log)
    {
        _problems = problems;
        _log = log;
    }

    private static string SingleLine(string? value) =>
        (value ?? string.Empty).Replace("\r", string.Empty).Replace("\n", string.Empty);

    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception exception, CancellationToken cancellationToken)
    {
        // El cliente corto la conexion: no hay a quien responderle.
        if (exception is OperationCanceledException && http.RequestAborted.IsCancellationRequested)
        {
            http.Response.StatusCode = 499;
            return true;
        }

        var (status, code, detail, extensions) = exception switch
        {
            AppException app => (ApiProblems.ToStatus(app.Kind), app.Code, app.Message, app.Extensions),
            // Invariantes del dominio propio (ej. "Cantidad >= 1"): su mensaje es para el usuario.
            // Las ArgumentException del framework (nombres de parametros internos) caen en el 500.
            ArgumentException arg when ThrownByOwnCode(arg) => (400, "invalido", arg.Message, NoExtensions),
            DbUpdateConcurrencyException => (409, "conflicto_concurrencia",
                "El recurso cambio mientras lo editabas. Recarga y volve a intentar.", NoExtensions),
            BadHttpRequestException bad => (bad.StatusCode, ApiProblems.DefaultCodeFor(bad.StatusCode),
                "La solicitud no es valida", NoExtensions),
            _ => (500, "error_interno", "Ocurrio un error inesperado. Intentalo de nuevo en unos minutos.", NoExtensions),
        };

        // Request.Path llega decodificado: sin esto, un %0A en la URL falsificaria lineas del log.
        var method = SingleLine(http.Request.Method);
        var path = SingleLine(http.Request.Path.Value);
        if (status >= 500)
            _log.LogError(exception, "Error no controlado en {Method} {Path}", method, path);
        else
            _log.LogInformation("Error de negocio {Code} ({Status}) en {Method} {Path}", code, status, method, path);

        http.Response.StatusCode = status;
        var pd = new ProblemDetails
        {
            Status = status,
            Title = ApiProblems.TitleFor(status),
            Detail = detail,
            Type = ApiProblems.TypeFor(code),
        };
        pd.Extensions[ApiProblems.ErrorCodeKey] = code;
        foreach (var (k, v) in extensions) pd.Extensions[k] = v;

        return await _problems.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = http,
            ProblemDetails = pd,
            Exception = exception,
        });
    }

    private static bool ThrownByOwnCode(Exception ex)
        => ex.TargetSite?.DeclaringType?.Assembly.GetName().Name?.StartsWith("VentaGamer", StringComparison.Ordinal) == true;
}
