using Microsoft.Extensions.Logging;
using PrintOk.Agent.Core;
using PrintOk.Agent.Tray.Startup;
using PrintOk.WindowsPrintAgent.Models;
using PrintOk.WindowsPrintAgent.Services;

namespace PrintOk.Agent.Tray.App;

/// <summary>What the window can do, without knowing how any of it is done.</summary>
public interface IAgentServices
{
    AgentStatus Status { get; }
    AgentSettings Settings { get; }
    Preferences Preferences { get; }
    string LogPath { get; }

    /// <returns>null once connected, otherwise what went wrong and what to do.</returns>
    Task<string?> PairAsync(string code);
    void Forget();
    Task<bool> PrintTestAsync(string? printer);
    IReadOnlyList<LocalPrinters.Entry> Printers();
    PrinterHealth Health(string? printer);
    /// <returns>null if saved, otherwise the reason.</returns>
    string? UsePrinter(string? printer);
    IAsyncEnumerable<Check> CheckUpAsync();
    Task<UpdateDecision> CheckForUpdateAsync();
    /// <returns>null if the installer has taken over, otherwise the reason.</returns>
    Task<string?> InstallUpdateAsync(UpdateManifest manifest);
    bool StartsWithWindows();
    bool SetStartsWithWindows(bool on);
    void Quit();
}

public sealed class AgentServices : IAgentServices
{
    private readonly CredentialStore _credentials;
    private readonly IPrinterSpooler _spooler;
    private readonly HttpClient _api;
    private readonly HttpClient _download = new();
    private readonly ILoggerFactory _loggers;
    private readonly ILogger _log;
    private readonly Action _quit;

    public AgentServices(
        AgentStatus status, AgentSettings settings, Preferences preferences, CredentialStore credentials,
        IPrinterSpooler spooler, HttpClient api, ILoggerFactory loggers, string logPath, Action quit)
    {
        Status = status;
        Settings = settings;
        Preferences = preferences;
        LogPath = logPath;
        _credentials = credentials;
        _spooler = spooler;
        _api = api;
        _loggers = loggers;
        _log = loggers.CreateLogger("PrintOk.Window");
        _quit = quit;
        _download.DefaultRequestHeaders.UserAgent.ParseAdd($"PrintOk/{AgentVersion.Current}");
    }

    public AgentStatus Status { get; }
    public AgentSettings Settings { get; }
    public Preferences Preferences { get; }
    public string LogPath { get; }

    public async Task<string?> PairAsync(string typed)
    {
        if (!PairingCodeInput.TryParse(typed, out var code))
        {
            return "That is not a pairing code. It is eight letters and numbers, shown on your dashboard as XXXX-XXXX.";
        }

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        using var http = new HttpClient { BaseAddress = new Uri(Settings.ApiBaseUrl) };
        PairResult result;
        try
        {
            result = await new PairingClient(_loggers.CreateLogger<PairingClient>(), http)
                .PairAsync(code, Settings.ApiBaseUrl, timeout.Token);
        }
        catch (OperationCanceledException)
        {
            result = PairResult.Failed(PairFailure.Unreachable);
        }

        if (result.Credentials is not { } paired)
        {
            // Opposite problems with opposite fixes: a new code cannot help a PC
            // that never reached the server.
            return result.Failure == PairFailure.Unreachable
                ? "PrintOk could not be reached, so the code has not been used. Check the internet and try the same code again."
                : "That code did not work. It may have expired or been used already. Get a new one from your dashboard.";
        }

        await _credentials.SaveAsync(paired);

        // Handed to the running worker, not just to disk: this is what it is waiting for.
        Settings.DeviceId = paired.DeviceId;
        Settings.DeviceToken = paired.DeviceToken;
        Identify(paired);
        Status.SetState(ConnectionState.Starting);
        _log.LogInformation("Connected to a shop from the window. The print loop starts on the next poll.");
        return null;
    }

    public void Identify(StoredCredentials paired)
    {
        Status.DeviceId = paired.DeviceId;
        Status.PrinterId = paired.PrinterId;
        Status.ShopId = paired.ShopId;
        Status.TokenExpiresAt = paired.TokenExpiresAt;
        Status.AuthMethod = "Device credential";
        _ = LearnShopNameAsync();
    }

    /// <summary>The name over the door. Public information, and only ever decoration here.</summary>
    public async Task LearnShopNameAsync()
    {
        for (int attempt = 0; attempt < 5 && Status.ShopName is null && Status.PrinterId is { } id; attempt++)
        {
            try
            {
                using var stream = await _api.GetStreamAsync($"/api/printers/{Uri.EscapeDataString(id)}");
                using var doc = await System.Text.Json.JsonDocument.ParseAsync(stream);
                if (doc.RootElement.TryGetProperty("shop", out var shop) && shop.TryGetProperty("name", out var name))
                {
                    Status.ShopName = name.GetString();
                    return;
                }
            }
            catch
            {
                // Offline at opening time is ordinary; try again shortly.
            }
            await Task.Delay(TimeSpan.FromSeconds(20 * (attempt + 1)));
        }
    }

    public void Forget()
    {
        _credentials.Delete();
        Settings.ForgetDevice();
        Status.ShopName = null;
        Status.ShopId = Status.PrinterId = Status.DeviceId = null;
        Status.TokenExpiresAt = null;
        Status.SetPaused(false);
        Status.SetState(ConnectionState.NotPaired, "This PC was disconnected from the shop here.");
        _log.LogInformation("Disconnected from the shop, from the window.");
    }

    public async Task<bool> PrintTestAsync(string? printer)
    {
        string? before = Settings.PrinterName;
        string path = TestPage.Create(printer ?? "Windows default printer", Status.ShopName);
        try
        {
            Settings.PrinterName = printer;
            return await _spooler.PrintDocumentAsync(path, new PrintOptions("PrintOk test page", IsColor: true, PaperSize: "A4"), default);
        }
        catch (Exception ex)
        {
            _log.LogWarning(ex, "The test page did not print.");
            return false;
        }
        finally
        {
            Settings.PrinterName = before;
            try { File.Delete(path); } catch { /* temp file */ }
        }
    }

    public IReadOnlyList<LocalPrinters.Entry> Printers()
    {
        try { return LocalPrinters.All(); }
        catch { return Array.Empty<LocalPrinters.Entry>(); }
    }

    public PrinterHealth Health(string? printer) => PrinterHealth.Of(printer);

    public string? UsePrinter(string? printer)
    {
        var file = new SettingsFile();
        if (!file.Write(new Dictionary<string, object?> { ["PrinterName"] = printer ?? "" }))
        {
            return $"The choice could not be saved to {file.Path}. PrintOk may be installed somewhere that needs administrator rights.";
        }
        Settings.PrinterName = printer;
        _log.LogInformation("Orders now print to '{Printer}'.", printer ?? "(Windows default)");
        return null;
    }

    public IAsyncEnumerable<Check> CheckUpAsync() => new SelfCheck(_api, Settings, Status).RunAsync();

    public Task<UpdateDecision> CheckForUpdateAsync() => new UpdateFeed(_api, _download, Settings).CheckAsync();

    public async Task<string?> InstallUpdateAsync(UpdateManifest manifest)
    {
        var download = await new UpdateFeed(_api, _download, Settings).DownloadAsync(manifest);
        if (!download.Ok) return download.Error;

        // Never on top of a customer's pages.
        while (Status.CurrentJob is not null) await Task.Delay(1000);

        _log.LogInformation("Installing version {Version}.", manifest.Version);
        var launch = UpdateChecker.LaunchInstaller(download.Path!);
        return launch.Ok ? null : launch.Error;
    }

    public bool StartsWithWindows() => AutoStart.IsEnabled();

    public bool SetStartsWithWindows(bool on)
    {
        if (!on) { AutoStart.Disable(); return true; }
        return AutoStart.Enable() != AutoStart.Method.None;
    }

    public void Quit() => _quit();
}
