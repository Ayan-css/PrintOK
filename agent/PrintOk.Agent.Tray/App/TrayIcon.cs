using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Threading;
using PrintOk.Agent.Tray.Views;
using PrintOk.WindowsPrintAgent.Models;
using Drawing = System.Drawing;
using Forms = System.Windows.Forms;

namespace PrintOk.Agent.Tray.App;

/// <summary>
/// The agent as Windows shows it: an icon by the clock with its state on it, a
/// menu, and the few things worth interrupting somebody for.
///
/// The icon outlives the window. The window is only a view of the agent.
/// </summary>
public sealed class TrayIcon : IDisposable
{
    private readonly AgentModel _model;
    private readonly Action _quit;
    private readonly Forms.NotifyIcon _icon;
    private readonly Forms.ToolStripMenuItem _pause;
    private readonly DispatcherTimer _tick = new() { Interval = TimeSpan.FromSeconds(2) };
    private readonly HashSet<string> _asked = new();
    private MainWindow? _window;
    private CashPopup? _popup;
    private ConnectionState _told = ConnectionState.Starting;
    private string? _painted;
    private string? _toldProblem;
    private DateTimeOffset _since = DateTimeOffset.Now;
    private Drawing.Icon? _drawn;

    public TrayIcon(AgentModel model, Action quit)
    {
        _model = model;
        _quit = quit;

        var menu = new Forms.ContextMenuStrip { Font = new Drawing.Font("Segoe UI", 9.75f), ShowImageMargin = false };
        var open = new Forms.ToolStripMenuItem("Open PrintOk", null, (_, _) => Open()) { Font = new Drawing.Font("Segoe UI", 9.75f, Drawing.FontStyle.Bold) };
        _pause = new Forms.ToolStripMenuItem("Pause printing", null, (_, _) => _model.TogglePause());
        menu.Items.Add(open);
        menu.Items.Add(new Forms.ToolStripSeparator());
        menu.Items.Add(_pause);
        menu.Items.Add("Open dashboard", null, (_, _) => Views.Open.Link(Views.Open.Dashboard));
        menu.Items.Add("Not printing? Check", null, (_, _) => Open().FindTheProblem());
        menu.Items.Add(new Forms.ToolStripSeparator());
        menu.Items.Add("Quit", null, (_, _) => _ = QuitAsync());
        menu.Opening += (_, _) =>
        {
            _pause.Text = _model.PauseLabel;
            _pause.Enabled = _model.IsConnectedToShop;
        };

        _icon = new Forms.NotifyIcon { ContextMenuStrip = menu, Text = "PrintOk" };
        _icon.MouseClick += (_, e) => { if (e.Button == Forms.MouseButtons.Left) Open(); };
        _icon.BalloonTipClicked += (_, _) => Open();

        _tick.Tick += (_, _) => Sync();
        _model.PropertyChanged += (_, _) => Paint();
        Paint();
        _icon.Visible = true;
        _tick.Start();
    }

    public Shell Open()
    {
        if (_window is null)
        {
            _window = new MainWindow(_model);
            _window.HiddenForTheFirstTime += () => Balloon("PrintOk is still printing", "Its icon is here, by the clock. Click it to open the window again.");
        }
        _window.Open();
        // Home shows the same order; asking twice at once reads as two orders.
        if (_window.Shell.Current == "Home") _popup?.Close();
        return _window.Shell;
    }

    private async Task QuitAsync()
    {
        if (!await Open().AskAsync("Quit PrintOk?", "Orders stop printing on this PC until you open it again. To keep printing, close the window instead.", "Quit", "Keep printing"))
            return;
        Leave();
    }

    public void Leave()
    {
        _tick.Stop();
        _icon.Visible = false;
        _popup?.Close();
        if (_window is not null) { _window.AllowClose = true; _window.Close(); }
        _quit();
    }

    // --- Saying things ----------------------------------------------------------

    private void Balloon(string title, string text, bool wrong = false) =>
        _icon.ShowBalloonTip(6000, title, text, wrong ? Forms.ToolTipIcon.Warning : Forms.ToolTipIcon.Info);

    private void Chime() { if (_model.Agent.Preferences.Sounds) System.Media.SystemSounds.Asterisk.Play(); }

    private void Sync()
    {
        // Once, when it breaks. A message every two seconds would be worse than silence.
        var state = _model.Agent.Status.State;
        if (state != _told)
        {
            if (state == ConnectionState.Offline)
                Balloon("PrintOk is offline", "This PC cannot reach PrintOk. Orders are kept safe and print when it is back.", wrong: true);
            else if (state == ConnectionState.NotPaired && _told != ConnectionState.Starting)
                Balloon("This PC is not connected to a shop", "Open PrintOk and connect it with a code from your dashboard.", wrong: true);
            else if (state == ConnectionState.Connected && _told is ConnectionState.Offline or ConnectionState.NotPaired)
                Balloon("PrintOk is connected", "Orders are printing again.");
            _told = state;
        }

        // A job that did not print is the one thing the customer will ask about first.
        var failed = _model.Agent.Status.History.All.FirstOrDefault(j => j.Outcome == JobOutcome.Failed && j.FinishedAt > _since);
        if (failed is not null && failed.Id != _toldProblem)
        {
            _toldProblem = failed.Id;
            Balloon($"{(string.IsNullOrWhiteSpace(failed.Token) ? "An order" : failed.Token)} did not print", failed.Problem ?? "Open PrintOk to see why.", wrong: true);
            Chime();
        }

        AskAboutCash();
    }

    /// <summary>One at a time and once per order. "Decide later" leaves it on Home and in the dashboard.</summary>
    private void AskAboutCash()
    {
        if (_popup is not null)
        {
            // Answered from the dashboard meanwhile.
            if (_popup.IsEnabled && _popup.DataContext is CashRow showing && _model.Cash.All(c => c.Id != showing.Id)) _popup.Close();
            return;
        }
        if (_model.Agent.Status.DecideCashJob is null) return;
        var row = _model.Cash.FirstOrDefault(c => !_asked.Contains(c.Id));
        if (row is null) return;
        _asked.Add(row.Id);
        Chime();
        if (!_model.Agent.Preferences.Popups) return;
        // It is already in front of them on Home.
        if (_window is { IsActive: true } && _window.Shell.Current == "Home") return;

        _popup = new CashPopup(_model, row);
        _popup.Closed += (_, _) => _popup = null;
        _popup.Show();
    }

    // --- The picture ------------------------------------------------------------

    private void Paint()
    {
        string wanted = _model.Lamp;
        if (wanted == _painted) return;
        _painted = wanted;
        // Past 63 characters Windows drops the whole tooltip on some builds.
        string text = $"PrintOk: {wanted}";
        _icon.Text = text.Length > 62 ? text[..62] : text;

        var next = Draw(_model.IsOpen && _model.PrinterFix is null);
        _icon.Icon = next;
        if (_drawn is not null) { DestroyIcon(_drawn.Handle); _drawn.Dispose(); }
        _drawn = next;
    }

    private static Drawing.Icon Draw(bool well)
    {
        using var bmp = new Drawing.Bitmap(32, 32);
        using (var g = Drawing.Graphics.FromImage(bmp))
        {
            g.SmoothingMode = Drawing.Drawing2D.SmoothingMode.AntiAlias;
            using (var file = Application.GetResourceStream(new Uri("pack://application:,,,/PrintOkAgent;component/printok.ico"))!.Stream)
            using (var mark = new Drawing.Icon(file, 32, 32))
                g.DrawIcon(mark, new Drawing.Rectangle(0, 0, 32, 32));

            // Nothing on the icon when all is well; a mark on it is a reason to look.
            if (!well)
            {
                g.FillEllipse(Drawing.Brushes.White, 15, 15, 17, 17);
                using var dot = new Drawing.SolidBrush(Drawing.Color.FromArgb(0xE5, 0x00, 0x6F));
                g.FillEllipse(dot, 17, 17, 13, 13);
            }
        }
        return Drawing.Icon.FromHandle(bmp.GetHicon());
    }

    [DllImport("user32.dll")] private static extern bool DestroyIcon(IntPtr handle);

    public void Dispose()
    {
        _tick.Stop();
        _icon.Visible = false;
        _icon.Dispose();
    }
}
