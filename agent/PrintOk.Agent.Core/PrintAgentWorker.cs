using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using PrintOk.WindowsPrintAgent.Models;

namespace PrintOk.WindowsPrintAgent.Services;

public class PrintAgentWorker : BackgroundService
{
    private readonly ILogger<PrintAgentWorker> _logger;
    private readonly HttpClient _httpClient;
    private readonly IPrinterSpooler _spooler;
    private readonly AgentSettings _settings;
    private readonly int _pollIntervalMs;
    private readonly int _idlePollIntervalMs;

    /// <summary>
    /// Whether the push channel is currently up. Written from the WebSocket
    /// task and read by the polling loop, hence volatile.
    /// </summary>
    private volatile bool _pushConnected;

    /// <summary>
    /// Cuts the idle wait short.
    ///
    /// Without it, a push channel dropping mid-wait would leave the agent
    /// sitting out the remainder of a 60-second sleep before returning to fast
    /// polling — and a customer standing at a counter would wait it out too.
    /// Released when push disconnects, so the loop resumes immediately.
    /// </summary>
    private readonly SemaphoreSlim _pollWake = new(0, 1);

    /// <summary>
    /// Shared status, so a host with a window can show what this loop is doing.
    /// Optional: the console host passes none and the worker behaves as before.
    /// </summary>
    private readonly AgentStatus? _status;

    public PrintAgentWorker(
        ILogger<PrintAgentWorker> logger,
        IHttpClientFactory httpClientFactory,
        IPrinterSpooler spooler,
        AgentSettings settings,
        AgentStatus? status = null)
    {
        _logger = logger;
        _httpClient = httpClientFactory.CreateClient("PrintOkApi");
        _spooler = spooler;
        _settings = settings;
        _pollIntervalMs = settings.PollIntervalMs;
        _idlePollIntervalMs = settings.IdlePollIntervalMs;
        _status = status;
        if (_status != null)
        {
            _status.DecideCashJob = DecideCashJobAsync;
            _status.Resumed = WakePolling;
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Nothing can be polled without a credential, but the host must not be
        // the one to decide that. The desktop agent pairs from its own window
        // while it is already running: when the host skipped registering this
        // worker because the PC was unpaired at startup, pairing succeeded, the
        // window said "This PC is paired and will start printing", and nothing
        // ever printed — there was no loop to start. Waiting here instead means
        // the credential arriving is enough, with no restart.
        if (!await WaitForCredentialAsync(stoppingToken)) return;

        _logger.LogInformation("PrintOk Windows Print Agent started. Polling interval: {Interval}ms", _pollIntervalMs);

        // Start background WebSocket push listener with auto-reconnect
        _ = Task.Run(() => ConnectAndListenWebSocketAsync(stoppingToken), stoppingToken);

        // Start periodic background telemetry heartbeat (every 30s)
        _ = Task.Run(() => StartHeartbeatLoopAsync(stoppingToken), stoppingToken);

        // Only a host that can ask someone (the tray) wants cash orders.
        if (_status != null) _ = Task.Run(() => CashJobLoopAsync(stoppingToken), stoppingToken);

        while (!stoppingToken.IsCancellationRequested)
        {
            // Disconnected from its window while running: wait for a new code
            // instead of polling with nothing to show the server.
            if (!await WaitForCredentialAsync(stoppingToken)) return;

            try
            {
                await PollAndProcessJobsAsync(stoppingToken);
            }
            catch (HttpRequestException ex)
            {
                _status?.SetState(ConnectionState.Offline, ex.Message);
                _logger.LogWarning("Network interruption while contacting Cloud API: {Message}. Reconnecting in {Interval}ms...", ex.Message, _pollIntervalMs);
            }
            catch (Exception ex)
            {
                _status?.SetState(ConnectionState.Offline, ex.Message);
                _logger.LogError(ex, "Unexpected error in Print Agent loop.");
            }

            // Push already fetches the moment a job is queued, so while it is
            // connected this loop is only a backstop for a missed notification.
            int delayMs = PollDelayMs(_pushConnected, _pollIntervalMs, _idlePollIntervalMs);

            // Waits, but returns early if push drops — see _pollWake.
            await _pollWake.WaitAsync(delayMs, stoppingToken);
        }
    }

    /// <summary>
    /// How long to wait before the next poll.
    ///
    /// Pure and public so the choice can be tested without standing up a
    /// worker, an HTTP client and a spooler. Falls back to the fast interval
    /// whenever the idle one is not a sensible larger number, so a bad config
    /// value degrades to the old behaviour rather than to a stalled agent.
    /// </summary>
    public static int PollDelayMs(bool pushConnected, int fastMs, int idleMs)
    {
        if (!pushConnected) return fastMs;
        return idleMs > fastMs ? idleMs : fastMs;
    }

    /// <summary>
    /// Records whether push is up, and wakes the polling loop when it goes
    /// down so the agent does not stay in slow mode while blind.
    /// </summary>
    private void SetPushConnected(bool connected)
    {
        bool was = _pushConnected;
        _pushConnected = connected;

        if (was && !connected)
        {
            WakePolling();
        }
    }

    /// <summary>
    /// Cuts the wait between polls short. Release is capped at one; a second call
    /// before the loop wakes is already covered by the first.
    /// </summary>
    private void WakePolling()
    {
        try { _pollWake.Release(); } catch (SemaphoreFullException) { }
    }

    /// <summary>
    /// Blocks until this PC has something to authenticate with.
    /// </summary>
    /// <returns>false only if the agent is shutting down.</returns>
    private async Task<bool> WaitForCredentialAsync(CancellationToken stoppingToken)
    {
        if (_settings.IsConfigured) return true;

        _logger.LogInformation("No credential yet. Waiting for this PC to be paired before polling for jobs.");
        _status?.SetState(ConnectionState.NotPaired, "This PC has not been paired yet.");

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await Task.Delay(1000, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                return false;
            }

            if (!_settings.IsConfigured) continue;

            _logger.LogInformation("Credential received. Starting the print loop — no restart needed.");
            _status?.SetState(ConnectionState.Starting);
            return true;
        }

        return false;
    }

    private async Task StartHeartbeatLoopAsync(CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            if (!_settings.IsConfigured)
            {
                await Task.Delay(1000, cancellationToken);
                continue;
            }

            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Post, "/api/agent/heartbeat")
                {
                    Content = JsonContent.Create(new { paperStatus = _status?.PaperStatus ?? "OK" })
                };
                ApplyAuthHeaders(request);

                using var response = await _httpClient.SendAsync(request, cancellationToken);
                if (response.IsSuccessStatusCode)
                {
                    _status?.RecordHeartbeat();
                    _status?.SetState(ConnectionState.Connected);
                    _logger.LogDebug("Heartbeat telemetry successfully sent to Cloud API.");
                }
                else if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
                {
                    _status?.SetState(ConnectionState.NotPaired,
                        _settings.HasDeviceToken
                            ? "This PC's credential was rejected. It may have been revoked from the dashboard."
                            : "The agent API key was rejected.");
                    _logger.LogError(
                        _settings.HasDeviceToken
                            ? "Cloud API rejected this device's token. It may have been revoked from the dashboard. Re-pair with a new pairing code."
                            : "Cloud API rejected the agent API key. Re-download appsettings.json from the PrintOk dashboard.");
                }
                else
                {
                    // Every other failure used to land here and vanish: no log
                    // line, no state change. The window sat on "Connecting…",
                    // the dashboard said the agent was offline, and the log file
                    // — the only thing a support request has — was silent about
                    // it. A 502 from a host still waking up is exactly this.
                    _status?.SetState(ConnectionState.Offline,
                        $"The server answered the heartbeat with {(int)response.StatusCode}.");
                    _logger.LogWarning(
                        "Heartbeat was refused with {Code} ({Reason}). Nothing will print until this clears.",
                        (int)response.StatusCode, response.ReasonPhrase);
                }
            }
            catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
            {
                _status?.SetState(ConnectionState.Offline, ex.Message);
                _logger.LogWarning("Heartbeat send failed: {Message}", ex.Message);
            }

            await Task.Delay(_settings.HeartbeatIntervalMs, cancellationToken);
        }
    }


    private async Task ConnectAndListenWebSocketAsync(CancellationToken cancellationToken)
    {
        int backoffMs = 1000;
        var wsUri = _settings.BuildWebSocketUri();

        while (!cancellationToken.IsCancellationRequested)
        {
            if (!_settings.IsConfigured)
            {
                await Task.Delay(1000, cancellationToken);
                continue;
            }

            // Ends with the agent, or with the pairing this connection was made on.
            using var link = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            void Drop() { try { link.Cancel(); } catch (ObjectDisposedException) { } }
            _settings.DeviceForgotten += Drop;
            try
            {
                using var ws = new System.Net.WebSockets.ClientWebSocket();

                // The credential goes in a header, never the URL, so the line
                // logged below cannot carry it into a support request.
                foreach (var header in _settings.WebSocketAuthHeaders())
                {
                    ws.Options.SetRequestHeader(header.Key, header.Value);
                }

                _logger.LogInformation("Connecting WebSocket push channel to {Uri}...", wsUri);
                await ws.ConnectAsync(wsUri, link.Token);
                _logger.LogInformation("WebSocket push channel connected.");
                _status?.RecordPush(true);
                // Push now delivers jobs the moment they are queued, so the
                // polling loop drops to its slow backstop interval.
                SetPushConnected(true);
                backoffMs = 1000; // Reset backoff on successful connection

                var buffer = new byte[4096];
                while (ws.State == System.Net.WebSockets.WebSocketState.Open && !cancellationToken.IsCancellationRequested)
                {
                    var result = await ws.ReceiveAsync(new ArraySegment<byte>(buffer), link.Token);
                    if (result.MessageType == System.Net.WebSockets.WebSocketMessageType.Close)
                    {
                        await ws.CloseAsync(System.Net.WebSockets.WebSocketCloseStatus.NormalClosure, "Closing", cancellationToken);
                        break;
                    }

                    string messageJson = System.Text.Encoding.UTF8.GetString(buffer, 0, result.Count);
                    if (messageJson.Contains("JOB_QUEUED"))
                    {
                        _logger.LogInformation("Received real-time JOB_QUEUED push notification! Triggering immediate job processing...");
                        try
                        {
                            await PollAndProcessJobsAsync(cancellationToken);
                        }
                        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
                        {
                            _logger.LogError(ex, "Push-triggered job processing failed; the polling loop will retry.");
                        }
                    }
                }

                // Left the receive loop without throwing — the server closed the
                // channel. Just as blind as an error, and it must not leave the
                // agent polling slowly.
                SetPushConnected(false);
                _status?.RecordPush(false);
            }
            catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
            {
                SetPushConnected(false);
                _status?.RecordPush(false);
                _logger.LogWarning("WebSocket push connection lost ({Message}). Reconnecting in {Backoff}ms...", ex.Message, backoffMs);
                await Task.Delay(backoffMs, cancellationToken);
                backoffMs = Math.Min(backoffMs * 2, 30000); // Max backoff 30 seconds
            }
            finally
            {
                _settings.DeviceForgotten -= Drop;
            }
        }
    }

    /// <summary>
    /// One batch at a time. A push notification and the polling loop can land
    /// together, and two batches at once would shuffle two customers' pages in
    /// the same tray.
    /// </summary>
    private readonly SemaphoreSlim _printing = new(1, 1);

    public async Task PollAndProcessJobsAsync(CancellationToken cancellationToken)
    {
        // Left on the server, not collected and held: a job this PC has claimed
        // is one no other PC in the shop can print. Once the server knows about
        // the pause it hands out nothing, and asking it is how this PC learns
        // that somebody pressed Resume on their phone.
        if (_status?.PauseUnsent == true)
        {
            await SendPauseAsync(cancellationToken);
            if (_status.PauseUnsent && _status.Paused) return;
        }

        await _printing.WaitAsync(cancellationToken);
        try
        {
            await PollAndPrintAsync(cancellationToken);
        }
        finally
        {
            _printing.Release();
        }
    }

    /// <summary>Tells the server about the button on this PC. Tried again at every poll until it answers.</summary>
    private async Task SendPauseAsync(CancellationToken cancellationToken)
    {
        bool paused = _status!.Paused;
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "/api/agent/pause") { Content = JsonContent.Create(new { paused }) };
            ApplyAuthHeaders(request);
            using var response = await _httpClient.SendAsync(request, cancellationToken);
            if (!response.IsSuccessStatusCode) return;
            var answer = await response.Content.ReadFromJsonAsync<PauseAnswer>(cancellationToken: cancellationToken);
            _status.AdoptPause(answer?.PausedUntil, answersButton: true);
        }
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
        {
            _logger.LogWarning("The server has not been told that printing is {State} yet ({Message}).", paused ? "paused" : "resumed", ex.Message);
        }
    }

    private async Task PollAndPrintAsync(CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/agent/jobs/pending");
        ApplyAuthHeaders(request);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
            {
                _logger.LogError(
                    _settings.HasDeviceToken
                        ? "Cloud API rejected this device's token while polling. It may have been revoked; re-pair this agent."
                        : "Cloud API rejected the agent API key while polling for jobs. Re-download appsettings.json from the PrintOk dashboard.");
            }
            else
            {
                _logger.LogWarning("Poll request returned non-success status code: {Code}", response.StatusCode);
            }
            return;
        }

        // Polling working is proof the platform is reachable, whatever the
        // heartbeat is doing. Without this the window could report "Connecting…"
        // indefinitely while jobs were in fact being collected and printed.
        _status?.SetState(_status.PushConnected ? ConnectionState.Connected : ConnectionState.Degraded);

        var pollResult = await response.Content.ReadFromJsonAsync<AgentPollResponse>(cancellationToken: cancellationToken);
        if (pollResult != null) _status?.AdoptPause(pollResult.PausedUntil);
        if (pollResult == null || pollResult.Jobs.Count == 0)
        {
            return;
        }

        _logger.LogInformation("Received {Count} pending print job(s).", pollResult.Jobs.Count);

        // A divider sheet before the batch, when the server says the counter is
        // busy enough to warrant one. Printed first so it separates this batch
        // from whatever is already sitting in the tray.
        await PrintSeparatorAsync(pollResult.Separator, pollResult.Jobs.Count, cancellationToken);

        foreach (var job in pollResult.Jobs)
        {
            await ProcessSingleJobAsync(job, cancellationToken);
        }
    }

    /// <summary>
    /// Prints the divider sheet, if this batch wants one.
    ///
    /// Failure here is logged and ignored. A missing divider is untidy; a batch
    /// that did not print because the divider failed is a shop's morning gone.
    /// </summary>
    private async Task PrintSeparatorAsync(string? mode, int jobCount, CancellationToken cancellationToken)
    {
        string? path = SeparatorSheet.TryCreate(mode, jobCount, _logger);
        if (path is null) return;

        try
        {
            _logger.LogInformation("Printing a '{Mode}' separator before {Count} job(s).", mode, jobCount);
            await _spooler.PrintDocumentAsync(path, new PrintOptions("PrintOk separator"), cancellationToken);
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogWarning("The separator sheet did not print ({Message}). Carrying on with the jobs.", ex.Message);
        }
        finally
        {
            try { File.Delete(path); } catch { /* temp file; nothing to report */ }
        }
    }

    private async Task ProcessSingleJobAsync(PrintJob job, CancellationToken cancellationToken)
    {
        _logger.LogInformation("Processing job '{JobId}' ({FileName})...", job.Id, job.FileName);

        // 1. Report Status: Downloading -> Printing
        await UpdateJobStatusAsync(job.Id, "Printing", cancellationToken: cancellationToken);
        _status?.StartJob(new JobRecord(
            job.Id, job.TokenNumber, job.FileName, PagesPrinted(job), job.Copies, job.IsColor, job.IsDuplex,
            job.PaperSize, job.TotalPriceInCents, JobOutcome.Printing, DateTimeOffset.Now));
        // Anything that leaves this method without printing is a problem, and
        // says so here once rather than at each way out.
        string? problem = "PrintOk closed before this finished.";

        string safeFileName = string.Concat(job.FileName.Split(Path.GetInvalidFileNameChars()));
        string tempFilePath = Path.Combine(Path.GetTempPath(), $"printok_{job.Id}_{safeFileName}");
        try
        {
            // 2. Decode temporary payload (base64 data URI for MVP)
            byte[] fileBytes = await LoadJobPayloadAsync(job, cancellationToken);

            // 3. Verify SHA-256 Checksum
            string computedChecksum = ComputeSha256(fileBytes);
            if (!string.Equals(computedChecksum, job.FileChecksum, StringComparison.OrdinalIgnoreCase))
            {
                _logger.LogError("Checksum mismatch for job '{JobId}'. Expected: {Expected}, Computed: {Computed}", job.Id, job.FileChecksum, computedChecksum);
                problem = "The file arrived damaged, so it was not printed. Ask the customer to send it again.";
                await UpdateJobStatusAsync(job.Id, "Failed", "File checksum verification failed.", cancellationToken);
                return;
            }

            // 4. Save payload to temporary file
            await File.WriteAllBytesAsync(tempFilePath, fileBytes, cancellationToken);

            // 5. Spool to Printer
            bool printSuccess = await _spooler.PrintDocumentAsync(
                tempFilePath,
                new PrintOptions(
                    job.FileName,
                    job.Copies,
                    job.IsColor,
                    job.IsDuplex,
                    job.PaperSize,
                    PrintOptions.ParseOrientation(job.Orientation),
                    PrintOptions.ParsePageRange(job.PageRange)),
                cancellationToken);

            if (printSuccess)
            {
                _logger.LogInformation("Job '{JobId}' printed successfully.", job.Id);
                problem = null;
                await UpdateJobStatusAsync(job.Id, "Completed", cancellationToken: cancellationToken);
            }
            else
            {
                problem = "The printer did not accept it. Check that it is switched on and has paper, then print again from the dashboard.";
                await UpdateJobStatusAsync(job.Id, "Failed", "Spooler failed to print document.", cancellationToken);
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to process job '{JobId}'.", job.Id);
            // Printed, and only the report of it failed: the paper is in the tray.
            if (problem is not null) problem = ex.Message;
            await UpdateJobStatusAsync(job.Id, "Failed", ex.Message, cancellationToken);
        }
        finally
        {
            _status?.FinishJob(problem);

            // 6. Mandatory Privacy Cleanup: Immediately delete temporary document file
            if (File.Exists(tempFilePath))
            {
                try
                {
                    File.Delete(tempFilePath);
                    _logger.LogInformation("Temporary file '{FilePath}' deleted successfully.", tempFilePath);
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Failed to delete temporary file '{FilePath}'.", tempFilePath);
                }
            }
        }
    }

    /// <summary>Pages the customer chose, not pages in the file.</summary>
    private static int PagesPrinted(PrintJob job) =>
        PrintOptions.ParsePageRange(job.PageRange)?.Count(p => p <= Math.Max(1, job.PageCount)) is > 0 and var chosen
            ? chosen
            : Math.Max(1, job.PageCount);

    /// <summary>
    /// Job payloads arrive either inline as a base64 data URI (local storage mode) or as
    /// a presigned object-storage URL (S3 mode). The media type varies by document, so
    /// match the data URI shape generically rather than assuming application/pdf.
    /// </summary>
    private async Task<byte[]> LoadJobPayloadAsync(PrintJob job, CancellationToken cancellationToken)
    {
        if (job.FileUrl.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
        {
            int separator = job.FileUrl.IndexOf("base64,", StringComparison.OrdinalIgnoreCase);
            if (separator < 0)
            {
                throw new InvalidOperationException("Job payload is a data URI but is not base64 encoded.");
            }

            return Convert.FromBase64String(job.FileUrl[(separator + "base64,".Length)..]);
        }

        return await _httpClient.GetByteArrayAsync(job.FileUrl, cancellationToken);
    }

    /// <summary>Keeps AgentStatus.CashJobs current, every few seconds.</summary>
    private async Task CashJobLoopAsync(CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            if (!_settings.IsConfigured)
            {
                _status?.SetCashJobs(Array.Empty<CashJob>());
                await Task.Delay(1000, cancellationToken);
                continue;
            }

            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Get, "/api/agent/cash-jobs");
                ApplyAuthHeaders(request);
                using var response = await _httpClient.SendAsync(request, cancellationToken);
                if (response.IsSuccessStatusCode)
                {
                    var body = await response.Content.ReadFromJsonAsync<CashJobsResponse>(cancellationToken: cancellationToken);
                    _status?.SetCashJobs(body?.Jobs ?? new List<CashJob>());
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogDebug("Cash order check failed: {Message}", ex.Message);
            }

            await Task.Delay(5000, cancellationToken);
        }
    }

    /// <summary>Approves (prints) or rejects one cash order. False if the server refused.</summary>
    public async Task<bool> DecideCashJobAsync(string jobId, bool approve)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post,
            $"/api/agent/cash-jobs/{Uri.EscapeDataString(jobId)}/{(approve ? "approve" : "reject")}");
        ApplyAuthHeaders(request);
        try
        {
            using var response = await _httpClient.SendAsync(request);
            // Approved means queued: fetch it now rather than at the next idle poll.
            if (response.IsSuccessStatusCode && approve) WakePolling();
            return response.IsSuccessStatusCode;
        }
        catch (Exception ex)
        {
            _logger.LogWarning("Could not answer cash order {JobId}: {Message}", jobId, ex.Message);
            return false;
        }
        finally
        {
            _status?.SetCashJobs(_status.CashJobs.Where(j => j.Id != jobId).ToList());
        }
    }

    private async Task UpdateJobStatusAsync(string jobId, string printState, string? errorMessage = null, CancellationToken cancellationToken = default)
    {
        var dto = new AgentUpdateStatusDto(jobId, printState, errorMessage);
        using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/agent/jobs/{jobId}/status")
        {
            Content = JsonContent.Create(dto)
        };
        ApplyAuthHeaders(request);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Failed to update status for job '{JobId}' to {State}. Status Code: {Code}", jobId, printState, response.StatusCode);
        }
    }

    private void ApplyAuthHeaders(HttpRequestMessage request) => _settings.Authorise(request);

    private static string ComputeSha256(byte[] data)
    {
        byte[] hashBytes = SHA256.HashData(data);
        return Convert.ToHexString(hashBytes).ToLowerInvariant();
    }
}
