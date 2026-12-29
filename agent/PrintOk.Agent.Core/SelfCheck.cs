using System.Net;
using PrintOk.WindowsPrintAgent.Models;

namespace PrintOk.WindowsPrintAgent.Services;

public enum CheckResult { Passed, Attention, Failed }

/// <param name="Name">What was looked at, in the shop owner's words.</param>
/// <param name="Detail">What was found and, if it is wrong, the next thing to do.</param>
public sealed record Check(string Name, CheckResult Result, string Detail);

/// <summary>
/// "Why isn't it printing?", answered by the agent instead of a phone call.
///
/// Runs in the order a person would: the line, the server, the pairing, live
/// updates. Stops where something is broken, because everything after it would
/// fail for the same reason and four red lines read as four problems.
/// </summary>
public sealed class SelfCheck
{
    private readonly HttpClient _http;
    private readonly AgentSettings _settings;
    private readonly AgentStatus _status;

    public SelfCheck(HttpClient http, AgentSettings settings, AgentStatus status)
    {
        _http = http;
        _settings = settings;
        _status = status;
    }

    public async IAsyncEnumerable<Check> RunAsync(
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        var server = await ServerAsync(cancellationToken);
        yield return server;
        if (server.Result == CheckResult.Failed) yield break;

        var pairing = await PairingAsync(cancellationToken);
        yield return pairing;
        if (pairing.Result == CheckResult.Failed) yield break;

        yield return _status.PushConnected
            ? new Check("Live updates", CheckResult.Passed, "New orders reach this PC the moment they are paid for.")
            : new Check("Live updates", CheckResult.Attention,
                "Reconnecting. Orders still arrive, a few seconds later than usual.");

        if (_status.Paused)
        {
            yield return new Check("Printing", CheckResult.Attention, "Paused on this PC. Orders are waiting until you resume.");
        }
    }

    private async Task<Check> ServerAsync(CancellationToken cancellationToken)
    {
        const string Name = "Internet and PrintOk";
        try
        {
            using var response = await _http.GetAsync("/health", cancellationToken);
            return response.IsSuccessStatusCode
                ? new Check(Name, CheckResult.Passed, "This PC can reach PrintOk.")
                : new Check(Name, CheckResult.Failed,
                    $"PrintOk answered with an error ({(int)response.StatusCode}). This is on our side; orders are kept safe until it clears.");
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            cancellationToken.ThrowIfCancellationRequested();
            return new Check(Name, CheckResult.Failed,
                "This PC cannot reach PrintOk. Open any website to see whether the internet is working. If it is, a firewall may be blocking PrintOk.");
        }
    }

    private async Task<Check> PairingAsync(CancellationToken cancellationToken)
    {
        const string Name = "Connection to your shop";
        if (!_settings.IsConfigured)
        {
            return new Check(Name, CheckResult.Failed, "This PC is not connected to a shop yet. Connect it with a code from your dashboard.");
        }

        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/agent/cash-jobs");
        _settings.Authorise(request);
        try
        {
            using var response = await _http.SendAsync(request, cancellationToken);
            return response.StatusCode switch
            {
                HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden => new Check(Name, CheckResult.Failed,
                    "Your shop no longer accepts this PC. It may have been removed from the dashboard. Connect it again with a new code."),
                _ when response.IsSuccessStatusCode => new Check(Name, CheckResult.Passed, "Your shop recognises this PC."),
                _ => new Check(Name, CheckResult.Attention, $"PrintOk could not confirm it just now ({(int)response.StatusCode}). Try again in a minute."),
            };
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            cancellationToken.ThrowIfCancellationRequested();
            return new Check(Name, CheckResult.Attention, "PrintOk stopped answering part-way through. Try again in a minute.");
        }
    }
}
