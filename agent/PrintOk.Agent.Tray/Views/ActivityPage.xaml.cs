using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using PrintOk.Agent.Tray.App;

namespace PrintOk.Agent.Tray.Views;

public partial class ActivityPage : UserControl
{
    private const int Shown = 500;
    private readonly Shell _shell;
    private readonly AgentModel _model;
    private readonly DispatcherTimer _tick = new() { Interval = TimeSpan.FromSeconds(2) };
    private long _length = -1;

    public ActivityPage(Shell shell, AgentModel model)
    {
        _shell = shell;
        _model = model;
        InitializeComponent();
        Everything.IsChecked = true;
        _tick.Tick += (_, _) => Read();
        IsVisibleChanged += (_, _) => { if (IsVisible) { Read(); _tick.Start(); } else _tick.Stop(); };
    }

    private void Filter(object sender, RoutedEventArgs e) { _length = -1; Read(); }

    private void Read()
    {
        try
        {
            var file = new FileInfo(_model.Agent.LogPath);
            if (file.Exists && file.Length == _length) return;
            _length = file.Exists ? file.Length : -1;
        }
        catch { return; }

        var rows = Tail().Select(l => new LogRow(l)).Where(r => r.Text.Length > 0);
        if (Problems.IsChecked == true) rows = rows.Where(r => r.IsProblem);
        // Newest at the top: what just happened is the question.
        var list = rows.Reverse().ToList();
        Rows.ItemsSource = list;
        Empty.Text = list.Count > 0 ? "" : Problems.IsChecked == true ? "No problems recorded." : "Nothing recorded yet.";
    }

    private IReadOnlyList<string> Tail(int lines = Shown)
    {
        try
        {
            // The worker is writing to this file, so it must be opened to share.
            using var stream = new FileStream(_model.Agent.LogPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            stream.Seek(-Math.Min(stream.Length, 400_000), SeekOrigin.End);
            using var reader = new StreamReader(stream, Encoding.UTF8);
            return reader.ReadToEnd().Split('\n').Select(l => l.TrimEnd('\r')).TakeLast(lines).ToList();
        }
        catch
        {
            return Array.Empty<string>();
        }
    }

    private string Report()
    {
        // Nothing here opens anything: no key, no pairing code, no customer's document.
        var s = _model.Agent.Status;
        return new StringBuilder()
            .AppendLine("PrintOk support report")
            .AppendLine($"Made: {DateTimeOffset.Now:yyyy-MM-dd HH:mm zzz}")
            .AppendLine($"Version: {_model.Version}")
            .AppendLine($"Windows: {Environment.OSVersion.VersionString}")
            .AppendLine($"State: {s.State}{(s.Paused ? ", paused" : "")}{(s.LastError is { } why ? $" ({why})" : "")}")
            .AppendLine($"Live updates: {(s.PushConnected ? "connected" : "not connected")}")
            .AppendLine($"Last contact: {s.LastHeartbeat?.ToString("yyyy-MM-dd HH:mm:ss") ?? "none"}")
            .AppendLine($"Printer: {_model.PrinterName} ({_model.PrinterCan}). {_model.PrinterState}")
            .AppendLine($"Shop: {_model.ShopId}, PC: {_model.DeviceId}")
            .AppendLine()
            .AppendJoin(Environment.NewLine, Tail(2000))
            .ToString();
    }

    private void CopyAll(object sender, RoutedEventArgs e)
    {
        try { Clipboard.SetText(Report()); _shell.Tell("Copied. Paste it into your message to support."); }
        catch { _shell.Tell("Windows would not copy it. Use Save for support instead."); }
    }

    private void SaveReport(object sender, RoutedEventArgs e)
    {
        var where = new Microsoft.Win32.SaveFileDialog
        {
            FileName = $"PrintOk report {DateTime.Now:yyyy-MM-dd HHmm}.txt",
            Filter = "Text file|*.txt",
            InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
        };
        if (where.ShowDialog(Window.GetWindow(this)) != true) return;
        try { File.WriteAllText(where.FileName, Report()); _shell.Tell("Saved. Attach it to an email to support@printok.store."); }
        catch (Exception ex) { _shell.Tell($"It could not be saved there. {ex.Message}"); }
    }
}
