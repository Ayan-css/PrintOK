using System.Text;

namespace PrintOk.WindowsPrintAgent.Services;

/// <summary>
/// A single-page A4 PDF, written by hand.
///
/// No PDF library: the agent ships as a self-contained binary that a shop
/// downloads over a phone connection, and adding a dependency to draw a few
/// lines of text is not a trade worth making. F1 is bold, F2 regular; the origin
/// is the bottom-left corner and the page is 595 by 842 points.
/// </summary>
internal static class SimplePdf
{
    /// <summary>
    /// Text for a (string) in the page. The built-in fonts have no letters
    /// beyond Latin, so a shop name in Hindi becomes question marks on the test
    /// page. Orders are drawn by PDFium and are not affected.
    /// </summary>
    public static string Escape(string s) =>
        new string(s.Select(c => c is >= ' ' and <= '~' ? c : '?').ToArray())
            .Replace("\\", "\\\\").Replace("(", "\\(").Replace(")", "\\)");

    public static byte[] Build(string content)
    {
        content = content.Replace("\r\n", "\n");
        var objects = new List<string>
        {
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
                + "/Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>",
            $"<< /Length {content.Length} >>\nstream\n{content}\nendstream",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        };

        var pdf = new StringBuilder("%PDF-1.4\n");
        var offsets = new List<int>();

        for (int i = 0; i < objects.Count; i++)
        {
            offsets.Add(pdf.Length);
            pdf.Append($"{i + 1} 0 obj\n{objects[i]}\nendobj\n");
        }

        int xref = pdf.Length;
        pdf.Append($"xref\n0 {objects.Count + 1}\n0000000000 65535 f \n");
        foreach (int offset in offsets) pdf.Append($"{offset:D10} 00000 n \n");
        pdf.Append($"trailer\n<< /Size {objects.Count + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF");

        return Encoding.ASCII.GetBytes(pdf.ToString());
    }
}
