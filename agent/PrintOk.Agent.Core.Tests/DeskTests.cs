using System.Net;
using Microsoft.Extensions.Logging.Abstractions;
using PrintOk.WindowsPrintAgent.Models;
using PrintOk.WindowsPrintAgent.Services;
using Xunit;

namespace PrintOk.Agent.Core.Tests;

/// <summary>What the window relies on: history, pausing, disconnecting and the check-up.</summary>
public class DeskTests
{
    private sealed class Server : HttpMessageHandler
    {
        private int _calls;
        public Func<HttpRequestMessage, string> Body = _ => "{}";
        public Func<HttpRequestMessage, HttpStatusCode> Answer = _ => HttpStatusCode.ServiceUnavailable;
        public int Calls => Volatile.Read(ref _calls);
        public readonly List<string> Paths = new();

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Interlocked.Increment(ref _calls);
            lock (Paths) Paths.Add(request.RequestUri?.AbsolutePath ?? "");
            return Task.FromResult(new HttpResponseMessage(Answer(request)) { Content = new StringContent(Body(request), System.Text.Encoding.UTF8, "application/json") });
        }

        public HttpClient Client() => new(this, disposeHandler: false) { BaseAddress = new Uri("http://127.0.0.1:9") };
    }

    private sealed class Factory : IHttpClientFactory
    {
        private readonly Server _server;
        public Factory(Server server) => _server = server;
        public HttpClient CreateClient(string name) => _server.Client();
    }

    private sealed class Printer : IPrinterSpooler
    {
        public Task<bool> PrintDocumentAsync(string tempFilePath, PrintOptions options, CancellationToken ct) => Task.FromResult(true);
    }

    private static AgentSettings Settings(string? token) => new()
    {
        ApiBaseUrl = "http://127.0.0.1:9",
        ApiKey = AgentSettings.PlaceholderApiKey,
        PollIntervalMs = 100,
        HeartbeatIntervalMs = 100,
        DeviceToken = token,
        DeviceId = token is null ? null : "dev_1",
    };

    private static JobRecord Job(string id, DateTimeOffset at, JobOutcome outcome = JobOutcome.Printed) =>
        new(id, "P-1", "notes.pdf", 3, 2, false, false, "A4", 600, outcome, at);

    [Fact]
    public void History_survives_a_restart_and_forgets_after_a_week()
    {
        string path = Path.Combine(Path.GetTempPath(), $"history-{Guid.NewGuid():N}.json");
        try
        {
            var first = new JobHistory(path);
            first.Put(Job("old", DateTimeOffset.Now.AddDays(-8)));
            first.Put(Job("today", DateTimeOffset.Now));
            first.Put(Job("interrupted", DateTimeOffset.Now, JobOutcome.Printing));

            var second = new JobHistory(path);
            Assert.DoesNotContain(second.All, j => j.Id == "old");
            Assert.Equal(JobOutcome.Printed, second.All.Single(j => j.Id == "today").Outcome);
            // Nobody knows whether that paper came out, so it must not say it did.
            Assert.Equal(JobOutcome.Failed, second.All.Single(j => j.Id == "interrupted").Outcome);

            File.WriteAllText(path, "{ not json");
            Assert.Empty(new JobHistory(path).All);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public async Task A_paused_PC_collects_no_orders_but_still_says_it_is_there()
    {
        var server = new Server { Answer = _ => HttpStatusCode.OK };
        var status = new AgentStatus();
        status.SetPaused(true);
        var worker = new PrintAgentWorker(NullLogger<PrintAgentWorker>.Instance, new Factory(server), new Printer(), Settings("token"), status);

        await worker.StartAsync(default);
        await Task.Delay(1200);
        string[] seen;
        lock (server.Paths) seen = server.Paths.ToArray();
        await worker.StopAsync(default);

        Assert.Contains(seen, p => p.Contains("heartbeat"));
        Assert.DoesNotContain(seen, p => p.EndsWith("/jobs/pending") || p.EndsWith("/agent/jobs"));
    }

    [Fact]
    public async Task Pause_is_one_button_on_the_PC_and_the_phone()
    {
        string? until = null;
        var server = new Server { Answer = _ => HttpStatusCode.OK };
        server.Body = r =>
        {
            if (r.RequestUri!.AbsolutePath == "/api/agent/pause")
            {
                bool pausing = r.Content!.ReadAsStringAsync().Result.Contains("true");
                until = pausing ? DateTimeOffset.UtcNow.AddHours(12).ToString("O") : null;
            }
            string value = until is null ? "null" : $"\"{until}\"";
            return $"{{\"jobs\":[],\"pausedUntil\":{value}}}";
        };
        var status = new AgentStatus();
        var worker = new PrintAgentWorker(NullLogger<PrintAgentWorker>.Instance, new Factory(server), new Printer(), Settings("token"), status);
        async Task Until(Func<bool> done) { for (int i = 0; i < 100 && !done(); i++) await Task.Delay(50); Assert.True(done()); }

        await worker.StartAsync(default);
        await Until(() => server.Calls > 2);

        status.SetPaused(true);
        await Until(() => until is not null && !status.PauseUnsent);
        Assert.True(status.Paused);

        until = null; // Resume, pressed on the phone.
        await Until(() => !status.Paused);

        until = DateTimeOffset.UtcNow.AddMinutes(30).ToString("O"); // And pause.
        await Until(() => status.Paused && status.PausedUntil is not null);

        status.SetPaused(false);
        await Until(() => until is null && !status.PauseUnsent);
        Assert.False(status.Paused);
        await worker.StopAsync(default);
    }

    [Fact]
    public async Task Disconnecting_stops_all_contact_without_a_restart()
    {
        var server = new Server { Answer = _ => HttpStatusCode.OK };
        var settings = Settings("token");
        var status = new AgentStatus();
        var worker = new PrintAgentWorker(NullLogger<PrintAgentWorker>.Instance, new Factory(server), new Printer(), settings, status);

        await worker.StartAsync(default);
        await Task.Delay(800);
        Assert.True(server.Calls > 0);

        settings.ForgetDevice();
        await Task.Delay(800);
        int after = server.Calls;
        await Task.Delay(1000);
        await worker.StopAsync(default);

        Assert.Equal(after, server.Calls);
        Assert.Equal(ConnectionState.NotPaired, status.State);
    }

    [Fact]
    public async Task The_check_up_stops_at_the_first_thing_that_is_broken()
    {
        var server = new Server();
        var down = await Run(new SelfCheck(server.Client(), Settings("token"), new AgentStatus()));
        Assert.Equal(CheckResult.Failed, Assert.Single(down).Result);

        server.Answer = r => r.RequestUri!.AbsolutePath == "/health" ? HttpStatusCode.OK : HttpStatusCode.Unauthorized;
        var removed = await Run(new SelfCheck(server.Client(), Settings("token"), new AgentStatus()));
        Assert.Equal(new[] { CheckResult.Passed, CheckResult.Failed }, removed.Select(c => c.Result));

        server.Answer = _ => HttpStatusCode.OK;
        var status = new AgentStatus();
        status.RecordPush(true);
        Assert.All(await Run(new SelfCheck(server.Client(), Settings("token"), status)), c => Assert.Equal(CheckResult.Passed, c.Result));
    }

    private static async Task<List<Check>> Run(SelfCheck check)
    {
        var all = new List<Check>();
        await foreach (var c in check.RunAsync()) all.Add(c);
        return all;
    }

    [Fact]
    public void The_test_page_is_a_real_pdf_whatever_the_shop_is_called()
    {
        string path = TestPage.Create("HP (front) \\ desk", "शर्मा Xerox (Main)");
        try
        {
            byte[] pdf = File.ReadAllBytes(path);
            Assert.StartsWith("%PDF-", System.Text.Encoding.ASCII.GetString(pdf, 0, 8));
            Assert.Contains("%%EOF", System.Text.Encoding.ASCII.GetString(pdf));
        }
        finally { File.Delete(path); }
    }
}
