using System.Windows;
using System.Windows.Media;

namespace PrintOk.Agent.Tray.Views;

/// <summary>The logo for dark backgrounds, from brand/ (images/mark-on-dark.svg).</summary>
public sealed class Mark : FrameworkElement
{
    private static readonly Geometry P = Geometry.Parse(
        "F0 M16 3h32a7 7 0 0 1 7 7v32a7 7 0 0 1-7 7H19v9a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3V10a7 7 0 0 1 7-7z"
        + "M21 13a2 2 0 0 0-2 2v22a2 2 0 0 0 2 2h22a2 2 0 0 0 2-2V15a2 2 0 0 0-2-2z");
    private static readonly Brush Dot = new SolidColorBrush(Color.FromRgb(0xE5, 0x00, 0x6F));

    protected override void OnRender(DrawingContext dc)
    {
        dc.PushTransform(new ScaleTransform(ActualWidth / 64, ActualHeight / 64));
        dc.DrawGeometry(Brushes.White, null, P);
        dc.DrawRoundedRectangle(Dot, null, new Rect(24.5, 18.5, 15, 15), 2.5, 2.5);
        dc.Pop();
    }
}
