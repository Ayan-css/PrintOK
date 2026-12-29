using Microsoft.Extensions.Logging;

namespace PrintOk.WindowsPrintAgent.Services;

/// <summary>
/// The sheet printed between batches on a busy counter.
///
/// Its whole job is to be obvious in a stack of paper, so a shop owner picking
/// up a pile can see where one customer's order ends and the next begins. That
/// makes a truly blank sheet a poor separator — it looks like a printer error
/// or a wasted page — so even "blank" carries a thick rule and a line of text.
///
/// Written as a PDF because that is what the rest of the pipeline already
/// prints: the same spooler, the same driver path, no second thing to go wrong
/// on a shop PC.
/// </summary>
public static class SeparatorSheet
{
    /// <summary>
    /// Writes a separator to a temp file and returns its path, or null if this
    /// batch does not want one.
    /// </summary>
    public static string? TryCreate(string? mode, int jobCount, ILogger logger)
    {
        if (string.IsNullOrWhiteSpace(mode) || mode == "none") return null;

        try
        {
            string heading = mode == "invoice"
                ? $"NEXT ORDER  -  {jobCount} job(s)"
                : "NEXT ORDER";

            string path = Path.Combine(Path.GetTempPath(), $"printok-separator-{Guid.NewGuid():N}.pdf");
            File.WriteAllBytes(path, BuildPdf(heading, DateTime.Now.ToString("HH:mm  d MMM yyyy")));
            return path;
        }
        catch (Exception ex)
        {
            // Never let a separator stop real work. A missing divider sheet is a
            // tidiness problem; a batch that did not print is a shop's morning.
            logger.LogWarning("Could not prepare a separator sheet: {Message}. Printing without one.", ex.Message);
            return null;
        }
    }

    private static byte[] BuildPdf(string heading, string subheading) => SimplePdf.Build($"""
        0 0 0 rg
        40 500 515 8 re f
        BT /F1 28 Tf 40 540 Td ({SimplePdf.Escape(heading)}) Tj ET
        BT /F2 12 Tf 40 470 Td ({SimplePdf.Escape(subheading)}) Tj ET
        40 440 515 3 re f
        """);
}
