using System.Text.Json;

namespace PrintOk.WindowsPrintAgent.Models;

public enum JobOutcome { Printing, Printed, Failed }

/// <summary>
/// One job as this PC saw it.
///
/// Enough for a shop owner to answer "did mine print?" from the counter, and
/// nothing more: no document, no phone number. The file name is there because it
/// is the only thing a customer can describe.
/// </summary>
public sealed record JobRecord(
    string Id,
    string? Token,
    string FileName,
    int Pages,
    int Copies,
    bool IsColor,
    bool IsDuplex,
    string? PaperSize,
    int? PriceInCents,
    JobOutcome Outcome,
    DateTimeOffset StartedAt,
    DateTimeOffset? FinishedAt = null,
    string? Problem = null)
{
    /// <summary>Printed sides, which is what a shop counts.</summary>
    public int Sides => Math.Max(1, Pages) * Math.Max(1, Copies);
}

/// <summary>
/// The jobs this PC has handled, kept for a week.
///
/// The counts in the window used to be "this session", so a PC that restarted at
/// lunch told its owner the shop had printed nothing all morning.
///
/// A week and no longer: file names are customers' information, and the reason
/// to have them here stops with the customer walking away satisfied. Older
/// entries are dropped on every load and save, not on a schedule somebody has to
/// remember.
/// </summary>
public sealed class JobHistory
{
    public static readonly TimeSpan Keep = TimeSpan.FromDays(7);
    private const int MaxEntries = 1000;

    private readonly object _gate = new();
    private readonly string? _path;
    private List<JobRecord> _jobs = new();

    /// <param name="path">Where to keep it, or null to keep it in memory only.</param>
    public JobHistory(string? path = null)
    {
        _path = path;
        Load();
    }

    /// <summary>Newest first.</summary>
    public IReadOnlyList<JobRecord> All { get { lock (_gate) return _jobs.ToList(); } }

    public IReadOnlyList<JobRecord> On(DateTime day)
    {
        lock (_gate) return _jobs.Where(j => j.StartedAt.LocalDateTime.Date == day.Date).ToList();
    }

    public void Put(JobRecord job)
    {
        lock (_gate)
        {
            _jobs.RemoveAll(j => j.Id == job.Id);
            _jobs.Insert(0, job);
            Trim();
            Save();
        }
    }

    public void Clear()
    {
        lock (_gate)
        {
            _jobs.Clear();
            Save();
        }
    }

    private void Trim()
    {
        var oldest = DateTimeOffset.Now - Keep;
        _jobs = _jobs.Where(j => j.StartedAt >= oldest).Take(MaxEntries).ToList();
    }

    private void Load()
    {
        if (_path is null) return;
        try
        {
            if (!File.Exists(_path)) return;
            _jobs = JsonSerializer.Deserialize<List<JobRecord>>(File.ReadAllText(_path)) ?? new();
            // Printing when the PC went off is not printing now, and nobody
            // knows whether the paper came out. Say so rather than guess.
            _jobs = _jobs.Select(j => j.Outcome == JobOutcome.Printing
                ? j with { Outcome = JobOutcome.Failed, Problem = "PrintOk stopped while this was printing. Check the tray before printing it again." }
                : j).ToList();
            Trim();
        }
        catch
        {
            // A damaged history is a history that starts again, not an agent that will not start.
            _jobs = new();
        }
    }

    private void Save()
    {
        if (_path is null) return;
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
            // Whole file, then swapped in: a power cut mid-write leaves the old one.
            string next = _path + ".new";
            File.WriteAllText(next, JsonSerializer.Serialize(_jobs));
            File.Move(next, _path, overwrite: true);
        }
        catch
        {
            // Being unable to remember a job must never stop the next one printing.
        }
    }
}
