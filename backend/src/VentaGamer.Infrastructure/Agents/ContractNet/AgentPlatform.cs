using System.Diagnostics;
using System.Threading.Channels;

namespace VentaGamer.Infrastructure.Agents.ContractNet;

/// <summary>
/// Agente de la plataforma: tiene nombre, un buzon propio y su propio hilo de control
/// (<see cref="RunAsync"/> corre en una Task aparte). Solo se comunica mandando mensajes ACL.
/// </summary>
public abstract class Agent
{
    protected Agent(string name) => Name = name;

    public string Name { get; }
    public abstract string Kind { get; }
    public abstract IReadOnlyList<string> ComponentTypes { get; }

    protected AgentPlatform Platform { get; private set; } = null!;

    internal void Attach(AgentPlatform platform) => Platform = platform;

    /// <summary>Loop del agente: lee su buzon hasta que la plataforma lo cierra.</summary>
    protected internal abstract Task RunAsync(ChannelReader<AclMessage> inbox, CancellationToken ct);
}

/// <summary>
/// Directory Facilitator (FIPA): paginas amarillas. Los vendedores se registran con los servicios
/// que ofrecen ("sell:Gpu") y el comprador busca a quien mandarle el CFP. Nadie conoce a nadie
/// por referencia: solo por nombre y servicio.
/// </summary>
public sealed class DirectoryFacilitator
{
    private readonly Dictionary<string, SortedSet<string>> _services = new(StringComparer.Ordinal);
    private readonly Lock _gate = new();

    public void Register(string agentName, IEnumerable<string> services)
    {
        lock (_gate)
        {
            foreach (var s in services)
            {
                if (!_services.TryGetValue(s, out var set)) _services[s] = set = new SortedSet<string>(StringComparer.Ordinal);
                set.Add(agentName);
            }
        }
    }

    /// <summary>Proveedores de un servicio en orden alfabetico (estable: el transcript no cambia de una corrida a otra).</summary>
    public IReadOnlyList<string> Search(string service)
    {
        lock (_gate)
            return _services.TryGetValue(service, out var set) ? set.ToList() : [];
    }
}

/// <summary>
/// Plataforma de agentes en proceso (el "AMS + MTS" de FIPA reducido a lo minimo): un buzon
/// <see cref="Channel{T}"/> por agente, un DF y el transcript con orden total por <c>Seq</c>.
/// Cada agente corre su loop en su propia Task: no hay llamadas directas entre agentes.
/// </summary>
public sealed class AgentPlatform : IAsyncDisposable
{
    private readonly Dictionary<string, Channel<AclMessage>> _mailboxes = new(StringComparer.Ordinal);
    private readonly List<Agent> _agents = [];
    private readonly List<Task> _loops = [];
    private readonly List<AclMessage> _transcript = [];
    private readonly Lock _gate = new();
    private readonly Stopwatch _clock = Stopwatch.StartNew();
    private readonly CancellationTokenSource _cts;
    private long _seq;

    public AgentPlatform(CancellationToken ct) => _cts = CancellationTokenSource.CreateLinkedTokenSource(ct);

    public DirectoryFacilitator Df { get; } = new();

    public IReadOnlyList<Agent> Agents => _agents;

    public TimeSpan Elapsed => _clock.Elapsed;

    public void Register(Agent agent)
    {
        agent.Attach(this);
        _agents.Add(agent);
        _mailboxes[agent.Name] = Channel.CreateUnbounded<AclMessage>(new UnboundedChannelOptions
        {
            SingleReader = true,
            SingleWriter = false,
        });
    }

    /// <summary>Arranca el loop de cada agente en su propia Task.</summary>
    public void Start()
    {
        foreach (var agent in _agents)
        {
            var inbox = _mailboxes[agent.Name].Reader;
            _loops.Add(Task.Run(() => agent.RunAsync(inbox, _cts.Token), _cts.Token));
        }
    }

    /// <summary>
    /// Transporte: estampa Seq y AtMs, lo anota en el transcript y lo deja en el buzon de cada
    /// destinatario. El lock hace que el orden del transcript sea el orden real de envio.
    /// </summary>
    public void Send(AclMessage message)
    {
        AclMessage stamped;
        lock (_gate)
        {
            stamped = message with
            {
                Seq = ++_seq,
                AtMs = Math.Round(_clock.Elapsed.TotalMilliseconds, 2),
            };
            _transcript.Add(stamped);
        }

        foreach (var receiver in stamped.Receivers)
            if (_mailboxes.TryGetValue(receiver, out var box))
                box.Writer.TryWrite(stamped);
    }

    public IReadOnlyList<AclMessage> Transcript()
    {
        lock (_gate) return _transcript.OrderBy(m => m.Seq).ToList();
    }

    public async ValueTask DisposeAsync()
    {
        foreach (var box in _mailboxes.Values) box.Writer.TryComplete();
        await _cts.CancelAsync();
        try { await Task.WhenAll(_loops); }
        catch (OperationCanceledException) { }
        _cts.Dispose();
    }
}
