namespace PrintOk.WindowsPrintAgent.Services;

/// <summary>
/// One sheet that proves the whole path: this PC, the driver, the printer.
///
/// Goes through the same spooler as a customer's order, so a page that comes out
/// means an order would too. The strip of greys and the magenta square are there
/// to be looked at: missing greys mean toner, a grey square means a mono printer.
/// </summary>
public static class TestPage
{
    public static string Create(string printer, string? shop)
    {
        string path = Path.Combine(Path.GetTempPath(), $"printok-test-{Guid.NewGuid():N}.pdf");
        File.WriteAllBytes(path, Build(printer, shop, DateTime.Now));
        return path;
    }

    public static byte[] Build(string printer, string? shop, DateTime when)
    {
        var greys = string.Concat(Enumerable.Range(0, 10).Select(i =>
            FormattableString.Invariant($"{i / 10.0:0.0} g {60 + i * 47.5:0.0} 250 47.5 60 re f\n")));

        // The mark, on the 64-unit grid it is drawn on (brand/build.py), at 2x.
        const string Mark = """
            q 2 0 0 2 60 640 cm
            0 g 9 15 46 46 re f 9 3 10 12 re f
            1 g 19 25 26 26 re f
            0.898 0 0.435 rg 24.5 30.5 15 15 re f
            Q
            """;

        return SimplePdf.Build($"""
            {Mark}
            0 g
            BT /F1 34 Tf 60 560 Td (It prints.) Tj ET
            BT /F2 13 Tf 60 524 Td ({SimplePdf.Escape(shop is null ? "This PC can print PrintOk orders." : $"Orders for {shop} will come out here.")}) Tj ET
            BT /F2 11 Tf 60 470 Td ({SimplePdf.Escape("Printer: " + printer)}) Tj ET
            BT /F2 11 Tf 60 452 Td ({SimplePdf.Escape("PC: " + Environment.MachineName)}) Tj ET
            BT /F2 11 Tf 60 434 Td ({SimplePdf.Escape(when.ToString("d MMM yyyy, HH:mm", System.Globalization.CultureInfo.InvariantCulture))}) Tj ET
            BT /F2 11 Tf 60 324 Td (Ten even steps from black to pale grey means the toner is good.) Tj ET
            {greys}
            """);
    }
}
