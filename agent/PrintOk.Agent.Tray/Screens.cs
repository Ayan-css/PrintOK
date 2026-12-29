#if DEBUG
using System.Diagnostics;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using PrintOk.Agent.Core;
using PrintOk.Agent.Tray.App;
using PrintOk.Agent.Tray.Theme;
using PrintOk.Agent.Tray.Views;
using PrintOk.WindowsPrintAgent.Models;
using PrintOk.WindowsPrintAgent.Services;

namespace PrintOk.Agent.Tray;

/// <summary>
/// Opens every screen with a made-up shop and saves a picture of each.
///
/// Debug builds only. WPF finds most of its mistakes when a screen is loaded,
/// so building is not enough to know that a page works; .github/workflows/
/// agent-screens.yml runs this on Windows and fails if any page throws.
/// </summary>
internal static class Screens
{
    private static string _folder = "";
    private static readonly List<string> Wrong = new();

    public static int Run(string folder)
    {
        _folder = folder;
        Directory.CreateDirectory(folder);
        // A binding to a name that does not exist says so here and nowhere else.
        PresentationTraceSources.Refresh();
        PresentationTraceSources.DataBindingSource.Listeners.Add(new Listener());
        PresentationTraceSources.DataBindingSource.Switch.Level = SourceLevels.Warning;

        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        Look.LoadControls(app);
        app.DispatcherUnhandledException += (_, e) => { Wrong.Add(e.Exception.ToString()); e.Handled = true; };
        app.Startup += async (_, _) =>
        {
            try { await AllAsync(); }
            catch (Exception ex) { Wrong.Add(ex.ToString()); }
            app.Shutdown();
        };
        app.Run();

        foreach (string w in Wrong.Distinct()) Console.Error.WriteLine(w);
        File.WriteAllLines(Path.Combine(folder, "problems.txt"), Wrong.Distinct());
        return Wrong.Count == 0 ? 0 : 1;
    }

    private static async Task AllAsync()
    {
        foreach (string look in new[] { "light", "dark" })
        {
            Look.Apply(look);
            var agent = new Sample();
            var model = new AgentModel(agent);
            await model.CheckForUpdateAsync();
            var shell = new Shell(model);
            using (var host = Host(shell))
            {
                await Settle(1600);
                Save(shell, $"{look}-1-home");
                foreach (string page in new[] { "Jobs", "Printer", "Activity", "Settings" })
                {
                    shell.Go(page);
                    await Settle(700);
                    Save(shell, $"{look}-2-{page.ToLowerInvariant()}");
                }
                await ((HelpPage)shell.Go("Help")).CheckAsync();
                await Settle(400);
                Save(shell, $"{look}-2-help");

                var asked = shell.AskAsync("Disconnect this PC?", "Customers’ orders will stop printing here straight away. To print again you will need a new code from your dashboard.",
                    "Disconnect", "Keep it connected", "DISCONNECT");
                await Settle(400);
                Save(shell, $"{look}-3-question");
                _ = asked;
            }

            // The other states Home can be in.
            foreach (string state in new[] { "printing", "paused", "offline", "empty" })
            {
                var other = new Sample(state);
                var home = new Shell(new AgentModel(other));
                using var host = Host(home);
                await Settle(1600);
                if (state == "printing") home.Tell("Order P-118 is on its way to the printer.");
                await Settle(200);
                Save(home, $"{look}-4-{state}");
            }

            var fresh = new Sample("new");
            var first = new Shell(new AgentModel(fresh));
            using (Host(first))
            {
                await Settle(600);
                Save(first, $"{look}-5-setup-1");
                fresh.Status.ShopName = "Sharma Xerox & Prints";
                fresh.Status.SetState(ConnectionState.Connected);
                for (int step = 2; step <= 4; step++)
                {
                    first.Steps!.Step(step);
                    await Settle(1500);
                    Save(first, $"{look}-5-setup-{step}");
                }
            }

            var popup = new CashPopup(model, model.Cash[0]);
            popup.Show();
            await Settle(500);
            Save((FrameworkElement)popup.Content, $"{look}-6-cash", (int)popup.ActualWidth, (int)popup.ActualHeight);
            popup.Close();
        }

        // The real window too, for the code that only runs there.
        var window = new MainWindow(new AgentModel(new Sample()));
        window.Open();
        await Settle(600);
        window.WindowState = WindowState.Maximized;
        await Settle(300);
        window.AllowClose = true;
        window.Close();

        using (new TrayIcon(new AgentModel(new Sample("offline")), () => { })) await Settle(2500);
    }

    /// <summary>A borderless host, because an ordinary window cannot be larger than the build machine's small screen.</summary>
    private static HwndSource Host(FrameworkElement content, int width = 1140, int height = 780)
    {
        var source = new HwndSource(new HwndSourceParameters("PrintOk screens", width, height) { WindowStyle = unchecked((int)0x90000000) });
        source.RootVisual = content;
        return source;
    }

    private static Task Settle(int ms) => Task.Delay(ms);

    private static void Save(FrameworkElement what, string name, int width = 1140, int height = 780)
    {
        const double Scale = 1.5;
        what.UpdateLayout();
        var picture = new RenderTargetBitmap((int)(width * Scale), (int)(height * Scale), 96 * Scale, 96 * Scale, PixelFormats.Pbgra32);
        picture.Render(what);
        var png = new PngBitmapEncoder();
        png.Frames.Add(BitmapFrame.Create(picture));
        using var file = File.Create(Path.Combine(_folder, name + ".png"));
        png.Save(file);
        Console.WriteLine(name);
    }

    private sealed class Listener : TraceListener
    {
        public override void Write(string? message) { }
        public override void WriteLine(string? message) { if (message is not null) Wrong.Add("Binding: " + message); }
    }

    private sealed class Sample : IAgentServices
    {
        private readonly bool _new;

        public Sample(string state = "open")
        {
            _new = state == "new";
            LogPath = Path.Combine(Path.GetTempPath(), "printok-sample.log");
            string T(int minutes) => DateTimeOffset.Now.AddMinutes(-minutes).ToString("yyyy-MM-dd HH:mm:ss zzz");
            File.WriteAllLines(LogPath, new[]
            {
                $"{T(200)} [Information] PrintOk.Window: PrintOk 2.0.0 started. Server: https://api.printok.store | Printer: prn_sample",
                $"{T(199)} [Information] PrintOk.WindowsPrintAgent.PrintAgentWorker: Live updates connected.",
                $"{T(64)} [Information] PrintOk.WindowsPrintAgent.PrintAgentWorker: Job P-114 printed. 4 sheets.",
                $"{T(41)} [Warning] PrintOk.WindowsPrintAgent.PrintAgentWorker: The printer did not accept job P-115. It is reported to the shop as failed.",
                $"{T(40)} [Information] PrintOk.Window: Orders now print to 'HP LaserJet Pro M404dn'.",
                $"{T(3)} [Information] PrintOk.WindowsPrintAgent.PrintAgentWorker: Job P-117 printed. 12 sheets.",
            });
            Settings = AgentSettings.FromConfiguration(new Microsoft.Extensions.Configuration.ConfigurationBuilder().Build());
            Settings.PrinterName = "HP LaserJet Pro M404dn";
            if (_new)
            {
                Status.SetState(ConnectionState.NotPaired);
                Settings.PrinterName = null;
                return;
            }

            Settings.DeviceToken = "sample";
            Status.ShopName = "Sharma Xerox & Prints";
            Status.ShopId = "shp_sample";
            Status.DeviceId = "dev_sample";
            Status.PrinterId = "prn_sample";
            Status.TokenExpiresAt = DateTimeOffset.Now.AddDays(300);
            Status.SetState(state == "offline" ? ConnectionState.Offline : ConnectionState.Connected);
            Status.RecordPush(state != "offline");
            if (state == "empty") return;

            JobRecord J(string token, string file, int pages, int copies, bool colour, bool both, int price, int ago, JobOutcome o = JobOutcome.Printed, string? why = null) =>
                new("job-" + token, token, file, pages, copies, colour, both, "A4", price, o, DateTimeOffset.Now.AddMinutes(-ago), DateTimeOffset.Now.AddMinutes(-ago), why);
            Status.History.Put(J("P-098", "Rent agreement final.pdf", 14, 2, false, true, 5600, 1500));
            Status.History.Put(J("P-099", "Resume Priya.pdf", 2, 5, false, false, 2000, 1480));
            Status.History.Put(J("P-114", "Unit 3 notes, Data Structures.pdf", 4, 1, false, true, 800, 64));
            Status.History.Put(J("P-115", "Poster A3 college fest.png", 1, 3, true, false, 6000, 41, JobOutcome.Failed, "The printer did not accept the page. Check that it is on and has paper."));
            Status.History.Put(J("P-116", "Aadhaar front and back.jpg", 1, 2, true, false, 2000, 22));
            Status.History.Put(J("P-117", "Lab manual, chapters 1 to 6.pdf", 12, 1, false, true, 2400, 3));
            if (state == "printing") Status.StartJob(J("P-118", "Project report, group 7.pdf", 38, 2, false, true, 15200, 0, JobOutcome.Printing));
            if (state == "paused") Status.SetPaused(true);
            if (state != "open") return;
            Status.SetCashJobs(new[]
            {
                new CashJob("c1", "P-119", "Passport photos sheet.pdf", 1, 4, 4000, "Rahul"),
                new CashJob("c2", "P-120", "Question bank.pdf", 26, 1, 5200),
            });
            Status.DecideCashJob = (_, _) => Task.FromResult(true);
        }

        public AgentStatus Status { get; } = new();
        public AgentSettings Settings { get; }
        public Preferences Preferences { get; } = Preferences.Load(null);
        public string LogPath { get; }
        public Task<string?> PairAsync(string code) => Task.FromResult<string?>(null);
        public void Forget() { }
        public Task<bool> PrintTestAsync(string? printer) => Task.FromResult(true);
        public IReadOnlyList<LocalPrinters.Entry> Printers() => new LocalPrinters.Entry[]
        {
            new("HP LaserJet Pro M404dn", true, false, true),
            new("Canon G3010 series", false, true, false),
            new("Microsoft Print to PDF", false, true, false),
        };
        public PrinterHealth Health(string? printer) => PrinterHealth.Ready;
        public string? UsePrinter(string? printer) { Settings.PrinterName = printer; return null; }
        public async IAsyncEnumerable<Check> CheckUpAsync()
        {
            await Task.Yield();
            yield return new Check("Internet and PrintOk", CheckResult.Passed, "This PC can reach PrintOk.");
            yield return new Check("Connection to your shop", CheckResult.Passed, "Your shop recognises this PC.");
            yield return new Check("Live updates", CheckResult.Attention, "Reconnecting. Orders still arrive, a few seconds later than usual.");
        }
        public Task<UpdateDecision> CheckForUpdateAsync() => Task.FromResult(UpdateDecision.None("This is the newest version."));
        public Task<string?> InstallUpdateAsync(UpdateManifest manifest) => Task.FromResult<string?>(null);
        public bool StartsWithWindows() => true;
        public bool SetStartsWithWindows(bool on) => true;
        public void Quit() { }
    }
}
#endif
