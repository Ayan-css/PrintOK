using System.Net.Http.Json;
using PrintOk.WindowsPrintAgent.Models;

namespace PrintOk.Agent.Core;

/// <summary>
/// Asks the server what the current build is, and puts the answer through
/// <see cref="UpdateChecker"/>.
///
/// Two clients on purpose. The one that talks to PrintOk carries this PC's
/// credential; the one that downloads the installer goes to GitHub and must not.
/// </summary>
public sealed class UpdateFeed
{
    private readonly HttpClient _api;
    private readonly AgentSettings _settings;
    private readonly UpdateChecker _checker;

    public UpdateFeed(HttpClient api, HttpClient download, AgentSettings settings)
    {
        _api = api;
        _settings = settings;
        _checker = new UpdateChecker(download);
    }

    public async Task<UpdateDecision> CheckAsync(CancellationToken cancellationToken = default)
    {
        if (!_settings.IsConfigured) return UpdateDecision.None("Connect this PC to a shop to check for updates.");
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, "/api/agent/update-manifest");
            _settings.Authorise(request);
            using var response = await _api.SendAsync(request, cancellationToken);
            if (!response.IsSuccessStatusCode) return UpdateDecision.None("Could not check for updates just now.");
            return _checker.Evaluate(await response.Content.ReadFromJsonAsync<UpdateManifest>(cancellationToken: cancellationToken));
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return UpdateDecision.None("Could not check for updates just now.");
        }
    }

    public Task<DownloadResult> DownloadAsync(UpdateManifest manifest, CancellationToken cancellationToken = default) =>
        _checker.DownloadVerifiedAsync(manifest, cancellationToken);
}
