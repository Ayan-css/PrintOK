using System.Printing;

namespace PrintOk.Agent.Tray.App;

/// <param name="Code">Sent to the server with each heartbeat.</param>
/// <param name="Text">Shown to the shop.</param>
public sealed record PrinterHealth(string Code, string Text, string? Fix = null)
{
    public bool Ok => Fix is null;

    public static readonly PrinterHealth Ready = new("OK", "Ready");
    public static readonly PrinterHealth Unknown = new("OK", "Windows does not say");

    /// <summary>
    /// What Windows knows about a printer's paper, lid and toner.
    ///
    /// The heartbeat used to say "OK" whatever the printer was doing, so a shop
    /// found out about an empty tray from the customer. How much a printer tells
    /// Windows depends on its driver: many cheap USB lasers report nothing at
    /// all, so silence is shown as "Ready" and never as a promise.
    /// </summary>
    public static PrinterHealth Of(string? printerName)
    {
        try
        {
            using var server = new LocalPrintServer();
            using var queue = string.IsNullOrWhiteSpace(printerName) ? server.DefaultPrintQueue : server.GetPrintQueue(printerName);
            queue.Refresh();

            if (queue.IsPaperJammed) return new("PAPER_JAM", "Paper is jammed", "Open the printer and clear the paper.");
            if (queue.IsOutOfPaper) return new("OUT_OF_PAPER", "Out of paper", "Load the tray. Printing carries on by itself.");
            if (queue.IsDoorOpened) return new("DOOR_OPEN", "A cover is open", "Close the printer's cover.");
            if (queue.HasPaperProblem) return new("PAPER_PROBLEM", "Paper problem", "Check the tray and the paper path.");
            if (queue.IsOffline || queue.IsNotAvailable) return new("OFFLINE", "Switched off or unplugged", "Turn the printer on and check its cable.");
            if (queue.IsPaused) return new("PAUSED", "Paused in Windows", "Open the printer in Windows and choose Resume.");
            if (queue.NeedUserIntervention || queue.IsInError) return new("ERROR", "Needs attention", "Look at the printer's own screen or lights.");
            if (queue.IsTonerLow) return Ready with { Text = "Ready, toner is low" };
            return Ready;
        }
        catch
        {
            return Unknown;
        }
    }
}
