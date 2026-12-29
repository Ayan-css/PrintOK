using System.Windows;
using System.Windows.Threading;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using PrintOk.Agent.Core;
using PrintOk.Agent.Tray.App;
using PrintOk.Agent.Tray.Theme;
using PrintOk.WindowsPrintAgent.Models;
using PrintOk.WindowsPrintAgent.Services;

namespace PrintOk.Agent.Tray;

/// <summary>
/// The Windows desktop agent.
///
/// One process, deliberately. The worker and the window live together, so the
/// window can read the worker's state directly and there is no local port or
/// pipe for anything else on the machine to connect to.
///
/// Started by Windows it stays out of sight; started by a person it opens,
/// because they clicked it expecting something to happen.
/// </summary>
internal static class Program
{
    private const string ShowSignal = "Local\\PrintOkShowWindow";

    private static readonly string DataFolder = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolderOption.Create), "PrintOk");

    [STAThread]
    private static int Main(string[] args)
    {
        bool Has(string flag) => args.Any(a => a.Equals(flag, StringComparison.OrdinalIgnoreCase));

        // Setup and uninstall call these and exit. They run before the mutex so
        // an installer repairing a running agent is not refused as a duplicate.
        if (Has("--install-autostart")) return Startup.AutoStart.Enable() == Startup.AutoStart.Method.None ? 1 : 0;
        if (Has("--remove-autostart")) { Startup.AutoStart.Disable(); return 0; }

#if DEBUG
        if (Has("--screens")) return Screens.Run(args[^1]);
#endif

        // One agent per PC. A second copy would poll the same queue and print
        // every job twice, which costs the shop paper and the customer trust.
        using var single = new Mutex(initiallyOwned: true, "Global\\PrintOkPrintAgent", out bool isFirst);
        if (!isFirst)
        {
            // Clicking the icon again means "show me the window".
            if (EventWaitHandle.TryOpenExisting(ShowSignal, out var show)) { show.Set(); show.Dispose(); }
            else MessageBox.Show("PrintOk is already running on this PC. Look for its icon near the clock.", "PrintOk", MessageBoxButton.OK, MessageBoxImage.Information);
            return 0;
        }

        string logPath = Path.Combine(DataFolder, "agent.log");
        var loggers = LoggerFactory.Create(b => b.AddProvider(new FileLoggerProvider(logPath)));
        var log = loggers.CreateLogger("PrintOk.Window");
        try
        {
            return Run(args, Has("--background"), logPath, loggers, log);
        }
        catch (Exception ex)
        {
            log.LogError(ex, "PrintOk could not start.");
            MessageBox.Show($"PrintOk could not start.\n\n{ex.Message}\n\nDetails are in:\n{logPath}", "PrintOk", MessageBoxButton.OK, MessageBoxImage.Error);
            return 1;
        }
    }

    private static int Run(string[] args, bool background, string logPath, ILoggerFactory loggers, ILogger log)
    {
        var builder = Host.CreateApplicationBuilder(new HostApplicationBuilderSettings
        {
            Args = args,
            // Shortcut, scheduled-task and Run-key launches all inherit an
            // unrelated working directory, so appsettings.json is found next to
            // the executable rather than wherever Windows happened to start us.
            ContentRootPath = AppContext.BaseDirectory,
        });
        builder.Configuration.AddEnvironmentVariables("PRINTOK_");

        var settings = AgentSettings.FromConfiguration(builder.Configuration);
        var status = new AgentStatus
        {
            ApiBaseUrl = settings.ApiBaseUrl,
            History = new JobHistory(Path.Combine(DataFolder, "history.json")),
        };
        var credentials = new CredentialStore(loggers.CreateLogger<CredentialStore>());
        var existing = credentials.LoadAsync().GetAwaiter().GetResult();
        if (existing is not null)
        {
            settings.DeviceToken = existing.DeviceToken;
            settings.DeviceId = existing.DeviceId;
        }
        else if (settings.IsConfigured)
        {
            status.AuthMethod = "Shared printer key (legacy)";
            status.PrinterId = settings.PrinterId;
            status.ShopId = settings.ShopId;
        }
        else
        {
            // Not an error: a new install has nothing yet, and the window exists to fix that.
            status.SetState(ConnectionState.NotPaired);
        }

        builder.Services.AddSingleton(settings);
        builder.Services.AddSingleton(status);
        builder.Services.AddSingleton<IPrinterSpooler, WindowsPrinterSpooler>();
        builder.Services.AddHttpClient("PrintOkApi", client =>
        {
            client.BaseAddress = new Uri(settings.ApiBaseUrl);
            client.Timeout = TimeSpan.FromSeconds(90);
        });
        builder.Logging.ClearProviders();
        builder.Logging.AddProvider(new FileLoggerProvider(logPath));

        // Always registered, connected or not: the worker waits for a credential
        // itself, so connecting from the window needs no restart.
        builder.Services.AddHostedService<PrintAgentWorker>();

        using var host = builder.Build();

        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        var preferences = Preferences.Load(Path.Combine(DataFolder, "window.json"));
        Look.LoadControls(app);
        Look.Apply(preferences.Theme);

        var api = host.Services.GetRequiredService<IHttpClientFactory>().CreateClient("PrintOkApi");
        var agent = new AgentServices(status, settings, preferences, credentials,
            host.Services.GetRequiredService<IPrinterSpooler>(), api, loggers, logPath, app.Shutdown);
        if (existing is not null) agent.Identify(existing);
        else _ = agent.LearnShopNameAsync();

        host.Start();
        log.LogInformation("PrintOk {Version} started. Server: {Url} | Printer: {Printer}",
            AgentVersion.Current, settings.ApiBaseUrl, status.PrinterId ?? "(not connected)");

        var model = new AgentModel(agent);
        using var tray = new TrayIcon(model, app.Shutdown);

        // A mistake in a screen must not stop the shop printing. Written down, and carried on.
        app.DispatcherUnhandledException += (_, e) =>
        {
            log.LogError(e.Exception, "Something in the window went wrong. Printing is not affected.");
            e.Handled = true;
        };

        using var show = new EventWaitHandle(false, EventResetMode.AutoReset, ShowSignal);
        var waiting = ThreadPool.RegisterWaitForSingleObject(show, (_, _) => app.Dispatcher.BeginInvoke(() => tray.Open()), null, -1, executeOnlyOnce: false);

        app.Startup += (_, _) =>
        {
            model.Start();
            if (!background || !settings.IsConfigured) app.Dispatcher.BeginInvoke(() => tray.Open(), DispatcherPriority.Loaded);
        };
        app.Run();

        waiting.Unregister(null);
        try { host.StopAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult(); }
        catch { /* on the way out regardless */ }
        return 0;
    }
}
