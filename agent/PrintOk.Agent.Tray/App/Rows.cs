using System.Globalization;
using PrintOk.WindowsPrintAgent.Models;

namespace PrintOk.Agent.Tray.App;

public static class Say
{
    private static readonly CultureInfo India = CreateIndia();
    private static CultureInfo CreateIndia()
    {
        try { return CultureInfo.GetCultureInfo("en-IN"); } catch { return CultureInfo.InvariantCulture; }
    }

    public static string Rupees(int paise) =>
        "₹" + (paise / 100m).ToString(paise % 100 == 0 ? "#,0" : "#,0.00", India);

    public static string Count(int n, string one, string? many = null) => $"{n} {(n == 1 ? one : many ?? one + "s")}";

    public static string Clock(DateTimeOffset t) => t.LocalDateTime.ToString("h:mm tt", CultureInfo.InvariantCulture).ToLowerInvariant();

    public static string Day(DateTime d) =>
        d.Date == DateTime.Today ? "Today"
        : d.Date == DateTime.Today.AddDays(-1) ? "Yesterday"
        : d.ToString("dddd, d MMMM", CultureInfo.InvariantCulture);
}

public sealed class JobRow
{
    public JobRow(JobRecord job, bool startsDay = false)
    {
        Id = job.Id;
        Token = string.IsNullOrWhiteSpace(job.Token) ? "" : job.Token!;
        File = job.FileName;
        Details = string.Join(", ", new[]
        {
            Say.Count(Math.Max(1, job.Pages), "page"),
            job.Copies > 1 ? Say.Count(job.Copies, "copy", "copies") : null,
            job.PaperSize,
            job.IsColor ? "colour" : "black & white",
            job.IsDuplex ? "both sides" : null,
        }.Where(s => !string.IsNullOrWhiteSpace(s)));
        Price = job.PriceInCents is { } p ? Say.Rupees(p) : "";
        Time = Say.Clock(job.StartedAt);
        Outcome = job.Outcome switch { JobOutcome.Printed => "Printed", JobOutcome.Failed => "Problem", _ => "Printing" };
        IsProblem = job.Outcome == JobOutcome.Failed;
        IsPrinting = job.Outcome == JobOutcome.Printing;
        Problem = job.Problem;
        DayHeading = startsDay ? Say.Day(job.StartedAt.LocalDateTime) : null;
    }

    public string Id { get; }
    public string Token { get; }
    public string File { get; }
    public string Details { get; }
    public string Price { get; }
    public string Time { get; }
    public string Outcome { get; }
    public bool IsProblem { get; }
    public bool IsPrinting { get; }
    public string? Problem { get; }
    /// <summary>Set on the first row of each day, which carries the day's name.</summary>
    public string? DayHeading { get; }
}

public sealed class CashRow
{
    public CashRow(CashJob job)
    {
        Id = job.Id;
        Token = job.TokenNumber ?? "";
        Amount = Say.Rupees(job.TotalPriceInCents);
        Customer = string.IsNullOrWhiteSpace(job.CustomerName) ? null : job.CustomerName;
        Details = $"{job.FileName}, {Say.Count(job.PageCount, "page")}, {Say.Count(job.Copies, "copy", "copies")}";
    }

    public string Id { get; }
    public string Token { get; }
    public string Amount { get; }
    public string? Customer { get; }
    public string Details { get; }
}

public sealed class PrinterRow
{
    public PrinterRow(LocalPrinters.Entry printer, bool inUse)
    {
        Name = printer.Name;
        InUse = inUse;
        IsDefault = printer.IsDefault;
        Can = string.Join(", ", new[]
        {
            printer.SupportsColour ? "Colour" : "Black & white",
            printer.SupportsDuplex ? "both sides" : "one side",
            printer.IsDefault ? "Windows default" : null,
        }.Where(s => s is not null));
    }

    public string Name { get; }
    public string Can { get; }
    public bool InUse { get; }
    public bool IsDefault { get; }
}

public sealed class CheckRow
{
    public CheckRow(string name, CheckTone tone, string detail) { Name = name; Tone = tone; Detail = detail; }
    public string Name { get; }
    public CheckTone Tone { get; }
    public string Detail { get; }
    public bool IsGood => Tone == CheckTone.Good;
    public bool IsBad => Tone == CheckTone.Bad;
}

public enum CheckTone { Good, Look, Bad }

public sealed class LogRow
{
    public LogRow(string line)
    {
        // 2026-12-30 01:44:07 +05:30 [Information] PrintOk.Thing: message
        int open = line.IndexOf('['), close = line.IndexOf(']');
        if (open == 27 && close > open && line.IndexOf(": ", close, StringComparison.Ordinal) is > 0 and var colon)
        {
            Time = DateTime.TryParse(line[..19], CultureInfo.InvariantCulture, DateTimeStyles.None, out var at)
                ? at.ToString(at.Date == DateTime.Today ? "h:mm:ss tt" : "d MMM, h:mm tt", CultureInfo.InvariantCulture).ToLowerInvariant()
                : line[5..19];
            Level = line[(open + 1)..close];
            Text = line[(colon + 2)..];
        }
        else
        {
            Time = "";
            Level = "";
            Text = line;
        }
    }

    public string Time { get; }
    public string Level { get; }
    public string Text { get; }
    public bool IsProblem => Level is "Warning" or "Error" or "Critical";
}
