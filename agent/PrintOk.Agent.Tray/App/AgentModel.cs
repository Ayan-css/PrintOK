using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Runtime.CompilerServices;
using System.Windows.Threading;
using PrintOk.Agent.Core;
using PrintOk.WindowsPrintAgent.Models;
using PrintOk.WindowsPrintAgent.Services;

namespace PrintOk.Agent.Tray.App;

/// <summary>
/// Everything the window shows, worked out from the worker's status.
///
/// One model for every screen, refreshed once a second and whenever the worker
/// says something changed. The screens only bind to it: no screen reads the
/// worker, so two of them can never disagree about whether the shop is open.
/// </summary>
public sealed class AgentModel : INotifyPropertyChanged
{
    private readonly IAgentServices _agent;
    private readonly DispatcherTimer _tick = new() { Interval = TimeSpan.FromSeconds(1) };
    private readonly Dispatcher _ui = Dispatcher.CurrentDispatcher;
    private DateTime _healthAt = DateTime.MinValue;
    private bool _askingPrinter;

    public AgentModel(IAgentServices agent)
    {
        _agent = agent;
        Printers = new ObservableCollection<PrinterRow>();
        ReadPrinters();
        _tick.Tick += (_, _) => Refresh();
        agent.Status.Changed += () => _ui.BeginInvoke(Refresh);
        Refresh();
    }

    public void Start()
    {
        _tick.Start();
        _ = CheckForUpdateAsync();
    }

    public IAgentServices Agent => _agent;
    public event PropertyChangedEventHandler? PropertyChanged;

    // --- The shop ---------------------------------------------------------------

    public string ShopName { get => _shopName; private set => Set(ref _shopName, value); }
    public bool IsConnectedToShop { get => _isConnectedToShop; private set => Set(ref _isConnectedToShop, value); }
    public string PcName { get; } = Environment.MachineName;
    public string Version { get; } = AgentVersion.Current;
    public string ServerAddress => _agent.Settings.ApiBaseUrl;
    public string ShopId => _agent.Status.ShopId ?? "Not connected";
    public string DeviceId => _agent.Status.DeviceId ?? "Not connected";
    public string ConnectedUntil => _agent.Status.TokenExpiresAt?.LocalDateTime.ToString("d MMMM yyyy") ?? "No end date";

    private string _shopName = "Your shop";
    private bool _isConnectedToShop;

    // --- Right now --------------------------------------------------------------

    /// <summary>The headline: what this PC is doing, in three words or so.</summary>
    public string Headline { get => _headline; private set => Set(ref _headline, value); }
    public string Detail { get => _detail; private set => Set(ref _detail, value); }
    /// <summary>The short form, beside the lamp.</summary>
    public string Lamp { get => _lamp; private set => Set(ref _lamp, value); }
    public bool IsOnline { get => _isOnline; private set => Set(ref _isOnline, value); }
    public bool IsOpen { get => _isOpen; private set => Set(ref _isOpen, value); }
    public bool IsPrinting { get => _isPrinting; private set => Set(ref _isPrinting, value); }
    public bool IsPaused { get => _isPaused; private set { if (Set(ref _isPaused, value)) Tell(nameof(PauseLabel)); } }
    public string PauseLabel => IsPaused ? "Resume printing" : "Pause printing";
    /// <summary>Offline: the useful button is the check-up, not Pause.</summary>
    public bool NeedsCheck { get => _needsCheck; private set => Set(ref _needsCheck, value); }

    private string _headline = "Starting", _detail = "", _lamp = "Starting";
    private bool _isOnline, _isOpen, _isPrinting, _isPaused, _needsCheck;

    // --- Today ------------------------------------------------------------------

    public string PrintedToday { get => _printedToday; private set => Set(ref _printedToday, value); }
    public string PagesToday { get => _pagesToday; private set => Set(ref _pagesToday, value); }
    public string TakenToday { get => _takenToday; private set => Set(ref _takenToday, value); }
    public string ProblemsToday { get => _problemsToday; private set => Set(ref _problemsToday, value); }
    public bool HasProblemsToday { get => _hasProblems; private set => Set(ref _hasProblems, value); }
    public IReadOnlyList<JobRow> Recent { get => _recent; private set => Set(ref _recent, value); }
    public bool HasJobs { get => _hasJobs; private set => Set(ref _hasJobs, value); }
    public IReadOnlyList<CashRow> Cash { get => _cash; private set { if (Set(ref _cash, value)) { Tell(nameof(HasCash)); Tell(nameof(CashHeading)); } } }
    public bool HasCash => Cash.Count > 0;
    public string CashHeading => Cash.Count == 1 ? "1 order is waiting for cash" : $"{Cash.Count} orders are waiting for cash";

    private string _printedToday = "0", _pagesToday = "0", _takenToday = "₹0", _problemsToday = "0";
    private bool _hasProblems, _hasJobs;
    private IReadOnlyList<JobRow> _recent = Array.Empty<JobRow>();
    private IReadOnlyList<CashRow> _cash = Array.Empty<CashRow>();
    private string _jobsSeen = "", _cashSeen = "";

    // --- Jobs -------------------------------------------------------------------

    public IReadOnlyList<JobRow> Jobs { get => _jobs; private set => Set(ref _jobs, value); }
    public string JobSearch { get => _jobSearch; set { if (Set(ref _jobSearch, value)) ListJobs(); } }
    /// <summary>"all", "printed" or "problems".</summary>
    public string JobFilter { get => _jobFilter; set { if (Set(ref _jobFilter, value)) ListJobs(); } }
    public string? NoJobs { get => _noJobs; private set => Set(ref _noJobs, value); }

    private IReadOnlyList<JobRow> _jobs = Array.Empty<JobRow>();
    private string _jobSearch = "", _jobFilter = "all";
    private string? _noJobs;

    private void ListJobs()
    {
        var rows = new List<JobRow>();
        DateTime? day = null;
        string find = JobSearch.Trim();
        foreach (var job in _agent.Status.History.All)
        {
            if (JobFilter == "printed" && job.Outcome != JobOutcome.Printed) continue;
            if (JobFilter == "problems" && job.Outcome != JobOutcome.Failed) continue;
            if (find.Length > 0 && !job.FileName.Contains(find, StringComparison.CurrentCultureIgnoreCase)
                && !(job.Token ?? "").Contains(find, StringComparison.OrdinalIgnoreCase)) continue;

            var on = job.StartedAt.LocalDateTime.Date;
            rows.Add(new JobRow(job, startsDay: on != day));
            day = on;
        }
        Jobs = rows;
        NoJobs = rows.Count > 0 ? null
            : find.Length > 0 ? $"Nothing in the last 7 days matches “{find}”."
            : JobFilter == "problems" ? "No problems in the last 7 days."
            : "Jobs appear here as this PC prints them.";
    }

    // --- Printer ----------------------------------------------------------------

    public ObservableCollection<PrinterRow> Printers { get; }
    public string PrinterName { get => _printerName; private set => Set(ref _printerName, value); }
    public string PrinterCan { get => _printerCan; private set => Set(ref _printerCan, value); }
    public string PrinterState { get => _printerState; private set => Set(ref _printerState, value); }
    /// <summary>What to do about the printer, or null when there is nothing to do.</summary>
    public string? PrinterFix { get => _printerFix; private set => Set(ref _printerFix, value); }
    public bool HasPrinter { get => _hasPrinter; private set => Set(ref _hasPrinter, value); }

    private string _printerName = "No printer", _printerCan = "", _printerState = "Checking";
    private string? _printerFix;
    private bool _hasPrinter;

    public void ReadPrinters()
    {
        string? chosen = string.IsNullOrWhiteSpace(_agent.Settings.PrinterName) ? null : _agent.Settings.PrinterName;
        var all = _agent.Printers();
        Printers.Clear();
        foreach (var p in all)
            Printers.Add(new PrinterRow(p, chosen is null ? p.IsDefault : p.Name.Equals(chosen, StringComparison.OrdinalIgnoreCase)));

        var used = Printers.FirstOrDefault(p => p.InUse);
        HasPrinter = used is not null;
        PrinterName = used?.Name ?? chosen ?? "No printer on this PC";
        PrinterCan = used?.Can ?? (chosen is null
            ? "Add a printer in Windows, then come back here."
            : "Windows no longer has this printer. Choose another below.");
        _healthAt = DateTime.MinValue;
    }

    public string? UsePrinter(string name)
    {
        string? problem = _agent.UsePrinter(name);
        ReadPrinters();
        _ = AskPrinterAsync();
        return problem;
    }

    /// <summary>Off the UI thread: a printer on a sleeping network share can take half a minute to answer.</summary>
    public async Task AskPrinterAsync()
    {
        if (_askingPrinter) return;
        _askingPrinter = true;
        _healthAt = DateTime.Now;
        try
        {
            string? name = string.IsNullOrWhiteSpace(_agent.Settings.PrinterName) ? null : _agent.Settings.PrinterName;
            var health = HasPrinter
                ? await Task.Run(() => _agent.Health(name))
                : new PrinterHealth("NO_PRINTER", "Not found", "Choose a printer on the Printer screen.");
            PrinterState = health.Text;
            PrinterFix = health.Fix;
            _agent.Status.PaperStatus = health.Code;
        }
        finally
        {
            _askingPrinter = false;
        }
    }

    // --- Updates ----------------------------------------------------------------

    public string UpdateText { get => _updateText; private set => Set(ref _updateText, value); }
    public UpdateManifest? Update { get => _update; private set { if (Set(ref _update, value)) Tell(nameof(HasUpdate)); } }
    public bool HasUpdate => Update is not null;
    public bool IsUpdating { get => _isUpdating; private set => Set(ref _isUpdating, value); }

    private string _updateText = "Not checked yet.";
    private UpdateManifest? _update;
    private bool _isUpdating;
    private DateTime _updateAt = DateTime.MinValue;

    public async Task CheckForUpdateAsync()
    {
        _updateAt = DateTime.Now;
        var decision = await _agent.CheckForUpdateAsync();
        Update = decision.Outcome == UpdateOutcome.Available ? decision.Manifest : null;
        UpdateText = decision.Outcome == UpdateOutcome.Available ? $"Version {decision.Manifest!.Version} is ready to install." : decision.Message;
    }

    public async Task InstallUpdateAsync()
    {
        if (Update is not { } manifest || IsUpdating) return;
        IsUpdating = true;
        UpdateText = "Downloading and checking the update.";
        string? problem = await _agent.InstallUpdateAsync(manifest);
        // On success the installer closes this app within a second or two.
        UpdateText = problem ?? "Installing. PrintOk will close and open again by itself.";
        if (problem is not null) IsUpdating = false;
    }

    // --- Doing things -----------------------------------------------------------

    public void TogglePause() => _agent.Status.SetPaused(!_agent.Status.Paused);

    public async Task<bool> DecideCashAsync(string id, bool approve) =>
        _agent.Status.DecideCashJob is { } decide && await decide(id, approve);

    // --- Working it out -----------------------------------------------------------

    public void Refresh()
    {
        var s = _agent.Status;
        IsConnectedToShop = s.State != ConnectionState.NotPaired;
        ShopName = s.ShopName ?? "Your shop";
        IsPaused = s.Paused;
        IsPrinting = s.CurrentJob is not null;
        IsOnline = s.State is ConnectionState.Connected or ConnectionState.Degraded;
        IsOpen = IsOnline && !s.Paused;
        NeedsCheck = s.State == ConnectionState.Offline;

        (Headline, Detail, Lamp) = Describe(s);

        if (DateTime.Now - _healthAt > TimeSpan.FromSeconds(IsPrinting ? 4 : 15)) _ = AskPrinterAsync();
        if (DateTime.Now - _updateAt > TimeSpan.FromHours(12) && _tick.IsEnabled) _ = CheckForUpdateAsync();

        // Lists are replaced only when they changed, or a row under the pointer
        // would be torn down and rebuilt every second.
        string cash = string.Join('|', s.CashJobs.Select(j => j.Id));
        if (cash != _cashSeen) { _cashSeen = cash; Cash = s.CashJobs.Select(j => new CashRow(j)).ToList(); }

        var all = s.History.All;
        string jobs = $"{DateTime.Today:d}|{all.Count}|{string.Join(',', all.Take(3).Select(j => j.Id + j.Outcome))}";
        if (jobs == _jobsSeen) return;
        _jobsSeen = jobs;

        var today = s.History.On(DateTime.Today);
        var printed = today.Where(j => j.Outcome == JobOutcome.Printed).ToList();
        int problems = today.Count(j => j.Outcome == JobOutcome.Failed);
        PrintedToday = printed.Count.ToString();
        PagesToday = printed.Sum(j => j.Sides).ToString();
        TakenToday = Say.Rupees(printed.Sum(j => j.PriceInCents ?? 0));
        ProblemsToday = problems.ToString();
        HasProblemsToday = problems > 0;
        HasJobs = all.Count > 0;
        Recent = all.Take(6).Select(j => new JobRow(j)).ToList();
        ListJobs();
    }

    private (string, string, string) Describe(AgentStatus s)
    {
        if (s.State == ConnectionState.NotPaired) return ("Not connected", s.LastError ?? "Connect this PC to your shop to start printing.", "Not connected");
        if (s.State == ConnectionState.Offline)
            return ("Can’t reach PrintOk", "Orders are kept safe and will print as soon as the connection is back.", "Offline");
        if (s.CurrentJob is { } job)
        {
            string which = string.IsNullOrWhiteSpace(job.Token) ? "an order" : job.Token!;
            return ($"Printing {which}", $"{job.FileName}, {Say.Count(job.Sides, "page")} in all.", "Printing");
        }
        if (s.Paused) return ("Printing is paused", s.PausedUntil is { } until
            ? $"Customers can still order. Their jobs wait until you resume, or until {Say.Clock(until)}."
            : "Customers can still order. Their jobs wait until you resume.", "Paused");
        if (s.State == ConnectionState.Starting) return ("Opening up", "Connecting to your shop.", "Connecting");
        if (PrinterFix is { } fix) return (PrinterState, fix, "Check the printer");
        return ("Ready to print", s.State == ConnectionState.Degraded
            ? "Orders print by themselves. Live updates are reconnecting, so they may take a few seconds longer."
            : "New orders print by themselves. You can close this window.", "Ready");
    }

    // ------------------------------------------------------------------------------

    private void Tell([CallerMemberName] string? name = null) => PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));

    private bool Set<T>(ref T field, T value, [CallerMemberName] string? name = null)
    {
        if (EqualityComparer<T>.Default.Equals(field, value)) return false;
        field = value;
        Tell(name);
        return true;
    }
}
