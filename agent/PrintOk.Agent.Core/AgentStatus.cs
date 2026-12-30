namespace PrintOk.WindowsPrintAgent.Models;

/// <summary>How the agent is currently getting on with the platform.</summary>
public enum ConnectionState
{
    Starting,
    /// <summary>Polling and heartbeating normally.</summary>
    Connected,
    /// <summary>Reachable, but the live push channel is down; polling still works.</summary>
    Degraded,
    /// <summary>The API cannot be reached at all. Nothing will print.</summary>
    Offline,
    /// <summary>No credential. The shop owner needs to pair this PC.</summary>
    NotPaired,
}

/// <summary>
/// A live, shared snapshot of what the worker is doing.
///
/// The desktop agent needs to show connection state, the last error, and a
/// running count of jobs — and the console host needs none of it. Rather than
/// give the worker a reference to a window it must not know about, the worker
/// writes here and any host reads.
///
/// Every member is safe to touch from any thread: the worker updates from its
/// polling loop while the UI thread paints from a timer.
/// </summary>
public sealed class AgentStatus
{
    private readonly object _gate = new();

    private ConnectionState _state = ConnectionState.Starting;
    private string? _lastError;
    private DateTimeOffset? _lastHeartbeat;
    private DateTimeOffset? _lastJobAt;
    private int _jobsPrinted;
    private int _jobsFailed;
    private bool _pushConnected;
    private bool _paused;
    private bool _pauseUnsent;
    private DateTimeOffset? _pausedUntil;
    private JobRecord? _current;

    /// <summary>Raised whenever anything below changes, so the UI can repaint.</summary>
    public event Action? Changed;

    public ConnectionState State { get { lock (_gate) return _state; } }
    public string? LastError { get { lock (_gate) return _lastError; } }
    public DateTimeOffset? LastHeartbeat { get { lock (_gate) return _lastHeartbeat; } }
    public DateTimeOffset? LastJobAt { get { lock (_gate) return _lastJobAt; } }
    public int JobsPrinted { get { lock (_gate) return _jobsPrinted; } }
    public int JobsFailed { get { lock (_gate) return _jobsFailed; } }
    public bool PushConnected { get { lock (_gate) return _pushConnected; } }

    /// <summary>What this PC has printed. In memory unless the host gives it a file.</summary>
    public JobHistory History { get; init; } = new();

    /// <summary>The job on its way to the printer right now, if there is one.</summary>
    public JobRecord? CurrentJob { get { lock (_gate) return _current; } }

    /// <summary>
    /// Held by the shop: orders stay queued on the server and nothing is
    /// collected. The server keeps the pause, so the button here and the one on
    /// the shop's phone are the same button, and it ends every pause by itself.
    /// </summary>
    public bool Paused { get { lock (_gate) return _paused; } }

    /// <summary>When the pause ends by itself, once the server has said.</summary>
    public DateTimeOffset? PausedUntil { get { lock (_gate) return _pausedUntil; } }

    /// <summary>
    /// Pressed here and not yet agreed with the server. Until it is, this PC
    /// holds the queue itself: Pause has to work with the internet down too.
    /// </summary>
    public bool PauseUnsent { get { lock (_gate) return _pauseUnsent; } }

    /// <summary>Set by the worker, to act the moment the button is pressed.</summary>
    public Action? Resumed { get; set; }

    /// <summary>The button on this PC.</summary>
    public void SetPaused(bool paused)
    {
        lock (_gate)
        {
            if (_paused == paused) return;
            _paused = paused;
            _pausedUntil = null;
            _pauseUnsent = true;
        }
        Changed?.Invoke();
        Resumed?.Invoke();
    }

    /// <summary>What the server says, whoever pressed the button.</summary>
    /// <param name="answersButton">True when this is the reply to the press itself.</param>
    public void AdoptPause(DateTimeOffset? until, bool answersButton = false)
    {
        bool paused = until > DateTimeOffset.Now;
        lock (_gate)
        {
            // An answer that was already on its way must not undo a press.
            if (_pauseUnsent && !(answersButton && paused == _paused)) return;
            _pauseUnsent = false;
            if (_paused == paused && _pausedUntil == until) return;
            _paused = paused;
            _pausedUntil = paused ? until : null;
        }
        Changed?.Invoke();
    }

    /// <summary>For a PC leaving its shop: the pause belonged to the shop.</summary>
    public void ForgetPause()
    {
        lock (_gate) { _paused = _pauseUnsent = false; _pausedUntil = null; }
        Changed?.Invoke();
    }

    /// <summary>
    /// What the printer itself reports, sent with every heartbeat. "OK" until a
    /// host that can ask Windows says otherwise; it used to be a constant.
    /// </summary>
    public string PaperStatus { get; set; } = "OK";

    /// <summary>The shop's name, once the server has told us.</summary>
    public string? ShopName { get; set; }

    /// <summary>Identity, filled in once at startup.</summary>
    public string? PrinterId { get; set; }
    public string? ShopId { get; set; }
    public string? DeviceId { get; set; }
    public string? ApiBaseUrl { get; set; }
    public DateTimeOffset? TokenExpiresAt { get; set; }
    public string? AuthMethod { get; set; }

    public void SetState(ConnectionState state, string? error = null)
    {
        lock (_gate)
        {
            if (_state == state && _lastError == error) return;
            _state = state;
            // A successful state clears the previous failure, so the window does
            // not keep showing an error that has since been resolved.
            _lastError = state is ConnectionState.Connected or ConnectionState.Degraded ? null : error;
        }
        Changed?.Invoke();
    }

    public void RecordHeartbeat()
    {
        lock (_gate) _lastHeartbeat = DateTimeOffset.Now;
        Changed?.Invoke();
    }

    public void RecordPush(bool connected)
    {
        lock (_gate) _pushConnected = connected;
        Changed?.Invoke();
    }

    public void StartJob(JobRecord job)
    {
        lock (_gate) _current = job;
        History.Put(job);
        Changed?.Invoke();
    }

    /// <summary>Closes the current job. A null problem means it printed.</summary>
    public void FinishJob(string? problem = null)
    {
        lock (_gate)
        {
            if (problem is null) _jobsPrinted++; else _jobsFailed++;
            _lastJobAt = DateTimeOffset.Now;
            if (_current is not null)
            {
                History.Put(_current with
                {
                    Outcome = problem is null ? JobOutcome.Printed : JobOutcome.Failed,
                    FinishedAt = DateTimeOffset.Now,
                    Problem = problem,
                });
                _current = null;
            }
        }
        Changed?.Invoke();
    }

    private IReadOnlyList<CashJob> _cashJobs = Array.Empty<CashJob>();

    /// <summary>Cash orders waiting at the counter, refreshed by the worker.</summary>
    public IReadOnlyList<CashJob> CashJobs { get { lock (_gate) return _cashJobs; } }

    /// <summary>Answers a cash order: true approves and prints it, false rejects it. Set by the worker.</summary>
    public Func<string, bool, Task<bool>>? DecideCashJob { get; set; }

    public void SetCashJobs(IReadOnlyList<CashJob> jobs)
    {
        lock (_gate) _cashJobs = jobs;
        Changed?.Invoke();
    }
}
