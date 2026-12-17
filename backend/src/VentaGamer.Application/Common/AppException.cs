namespace VentaGamer.Application.Common;

/// <summary>
/// Tipo de problema, independiente de HTTP: la capa Api lo traduce a un status code.
/// Asi Application no conoce ASP.NET pero cada error sabe "que clase de error es".
/// </summary>
public enum ProblemKind
{
    Validation,
    Unauthorized,
    Forbidden,
    NotFound,
    Conflict,
    Locked,
    PreconditionFailed,
    PreconditionRequired,
    UnprocessableEntity,
    TooManyRequests,
    ServiceUnavailable,
}

/// <summary>
/// Base de los errores esperables del negocio (C1). El manejador global de la Api los convierte
/// en ProblemDetails (RFC 9457) con <c>error</c> = <see cref="Code"/>: un codigo estable que el
/// frontend traduce, y el <c>detail</c> = mensaje legible en espanol.
/// </summary>
public abstract class AppException : Exception
{
    protected AppException(string code, ProblemKind kind, string message, Exception? inner = null)
        : base(message, inner)
    {
        Code = code;
        Kind = kind;
    }

    /// <summary>Codigo de maquina (snake_case, estable entre versiones).</summary>
    public string Code { get; }

    public ProblemKind Kind { get; }

    /// <summary>Datos extra que viajan como miembros de extension del ProblemDetails.</summary>
    public virtual IReadOnlyDictionary<string, object?> Extensions { get; } = new Dictionary<string, object?>();
}

/// <summary>Dato invalido enviado por el cliente (400) detectado en la capa de aplicacion.</summary>
public sealed class RequestValidationException : AppException
{
    public RequestValidationException(string message, string code = "invalido")
        : base(code, ProblemKind.Validation, message) { }
}

/// <summary>Recurso inexistente con un codigo especifico (404).</summary>
public sealed class ResourceNotFoundException : AppException
{
    public ResourceNotFoundException(string code, string message)
        : base(code, ProblemKind.NotFound, message) { }
}

/// <summary>El token es valido pero no trae los claims esperados (401, nunca un 500).</summary>
public sealed class SessionInvalidException : AppException
{
    public SessionInvalidException()
        : base("sesion_invalida", ProblemKind.Unauthorized, "La sesion no es valida. Volve a iniciar sesion.") { }
}
