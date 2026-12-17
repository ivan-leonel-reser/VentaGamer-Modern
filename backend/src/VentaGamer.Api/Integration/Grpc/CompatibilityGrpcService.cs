using System.Globalization;
using Google.Protobuf.WellKnownTypes;
using Grpc.Core;
using Microsoft.AspNetCore.Authorization;
using VentaGamer.Api.Integration.Grpc.V1;
using VentaGamer.Application.Common;
using VentaGamer.Application.Compatibility;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Api.Integration.Grpc;

/// <summary>
/// Servicio gRPC del motor de compatibilidad. No tiene reglas propias: todo delega en
/// <see cref="ICompatibilityService"/>, la misma fuente que usan la API REST, el carrito y el bot.
/// Anonimo a proposito: devuelve lo mismo que <c>/api/compatibility/*</c> y el stock que ya se
/// empuja por SignalR a cualquier visitante (datos publicos del catalogo). Queda bajo el rate
/// limit global y el stream tiene tope de suscriptores (<see cref="StockFeed.MaxSubscribers"/>).
/// </summary>
[AllowAnonymous]
public sealed class CompatibilityGrpcService : Compatibility.CompatibilityBase
{
    private const int MaxIds = 30;

    private readonly ICompatibilityService _compat;
    private readonly StockFeed _feed;

    public CompatibilityGrpcService(ICompatibilityService compat, StockFeed feed)
    {
        _compat = compat;
        _feed = feed;
    }

    public override async Task<CheckReply> Check(CheckRequest request, ServerCallContext context)
    {
        if (request.ProductIds.Count == 0)
            throw new RpcException(new Status(StatusCode.InvalidArgument, "Hay que mandar al menos un producto"));
        if (request.ProductIds.Count > MaxIds)
            throw new RpcException(new Status(StatusCode.InvalidArgument, $"No se pueden evaluar mas de {MaxIds} productos por vez"));

        var result = await Guard(() => _compat.CheckAsync(request.ProductIds.ToList(), context.CancellationToken));

        var reply = new CheckReply
        {
            IsCompatible = result.IsCompatible,
            Total = Money(result.Total),
            EstimatedWatts = result.EstimatedWatts,
            RecommendedPsuWatts = result.RecommendedPsuWatts,
            Summary = result.Summary,
        };
        reply.Violations.AddRange(result.Violations.Select(ToFinding));
        reply.Warnings.AddRange(result.Warnings.Select(ToFinding));
        reply.Conflicts.AddRange(result.Conflicts);
        reply.MissingTypes.AddRange(result.MissingTypes);
        reply.Items.AddRange(result.Items.Select(i => new BuildItem
        {
            ProductId = i.ProductId,
            ComponentType = i.ComponentType,
            Title = i.Title,
            Brand = i.Brand,
            Price = Money(i.Price),
            Stock = i.Stock,
        }));
        return reply;
    }

    public override async Task<CandidatesReply> GetCandidates(CandidatesRequest request, ServerCallContext context)
    {
        if (!System.Enum.TryParse<ComponentType>(request.ComponentType, ignoreCase: true, out var type) ||
            type is ComponentType.Monitor or ComponentType.Peripheral)
            throw new RpcException(new Status(StatusCode.InvalidArgument, "component_type invalido"));
        if (request.ContextProductIds.Count > MaxIds)
            throw new RpcException(new Status(StatusCode.InvalidArgument, $"El contexto admite hasta {MaxIds} productos"));

        decimal? maxPrice = null;
        if (!string.IsNullOrWhiteSpace(request.MaxPrice))
        {
            if (!decimal.TryParse(request.MaxPrice, NumberStyles.Number, CultureInfo.InvariantCulture, out var mp) || mp <= 0)
                throw new RpcException(new Status(StatusCode.InvalidArgument, "max_price invalido"));
            maxPrice = mp;
        }

        var take = request.Take <= 0 ? 20 : Math.Min(request.Take, 60);
        var candidates = await Guard(() => _compat.GetCandidatesAsync(
            type, request.ContextProductIds.ToList(), maxPrice, take, context.CancellationToken));

        var reply = new CandidatesReply();
        reply.Candidates.AddRange(candidates.Select(c =>
        {
            var item = new Candidate
            {
                ProductId = c.ProductId,
                Title = c.Title,
                Brand = c.Brand,
                Model = c.Model,
                Price = Money(c.Price),
                Stock = c.Stock,
                Reason = c.Reason,
            };
            item.Warnings.AddRange(c.Warnings);
            return item;
        }));
        return reply;
    }

    public override async Task WatchStock(WatchStockRequest request, IServerStreamWriter<StockLevel> responseStream, ServerCallContext context)
    {
        var filter = request.ProductIds.Count == 0 ? null : request.ProductIds.ToHashSet();

        using var subscription = _feed.TrySubscribe()
            ?? throw new RpcException(new Status(StatusCode.ResourceExhausted, "Hay demasiados streams abiertos, proba mas tarde"));

        try
        {
            await foreach (var level in subscription.Reader.ReadAllAsync(context.CancellationToken))
            {
                if (filter is not null && !filter.Contains(level.ProductId)) continue;

                await responseStream.WriteAsync(new StockLevel
                {
                    ProductId = level.ProductId,
                    Stock = level.Stock,
                    ChangedAt = Timestamp.FromDateTime(DateTime.UtcNow),
                }, context.CancellationToken);
            }
        }
        catch (OperationCanceledException) when (context.CancellationToken.IsCancellationRequested)
        {
            // El cliente corto el stream: fin normal.
        }
    }

    private static Finding ToFinding(RuleFindingDto f)
    {
        var finding = new Finding { Code = f.Code, Rule = f.Rule, Severity = f.Severity, Message = f.Message };
        finding.ProductIds.AddRange(f.ProductIds);
        return finding;
    }

    private static string Money(decimal value) => value.ToString("0.00", CultureInfo.InvariantCulture);

    /// <summary>
    /// Las excepciones de aplicacion traen un mensaje pensado para el cliente; cualquier otra
    /// cosa sale como Internal generico (gRPC no manda detalles con EnableDetailedErrors=false).
    /// </summary>
    private static async Task<T> Guard<T>(Func<Task<T>> call)
    {
        try
        {
            return await call();
        }
        catch (AppException ex)
        {
            var code = ex.Kind switch
            {
                ProblemKind.Validation or ProblemKind.UnprocessableEntity => StatusCode.InvalidArgument,
                ProblemKind.NotFound => StatusCode.NotFound,
                ProblemKind.TooManyRequests => StatusCode.ResourceExhausted,
                ProblemKind.ServiceUnavailable => StatusCode.Unavailable,
                _ => StatusCode.FailedPrecondition,
            };
            throw new RpcException(new Status(code, ex.Message));
        }
    }
}
