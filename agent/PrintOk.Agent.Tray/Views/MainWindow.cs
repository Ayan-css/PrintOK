using System.ComponentModel;
using System.Windows;
using System.Windows.Media.Imaging;
using System.Windows.Shell;
using PrintOk.Agent.Tray.App;

namespace PrintOk.Agent.Tray.Views;

/// <summary>
/// The edges of the window. Everything in it is <see cref="Views.Shell"/>.
///
/// Closing it hides it: the shop's printing must not depend on a window staying
/// open on a counter PC.
/// </summary>
public sealed class MainWindow : Window
{
    private readonly AgentModel _model;

    public MainWindow(AgentModel model)
    {
        _model = model;
        Title = "PrintOk";
        Icon = BitmapFrame.Create(new Uri("pack://application:,,,/PrintOkAgent;component/printok.ico"));
        Width = 1140;
        Height = 780;
        MinWidth = 960;
        MinHeight = 620;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        // Small laptops: never taller than the screen they are on.
        Height = Math.Min(Height, SystemParameters.WorkArea.Height - 24);
        Width = Math.Min(Width, SystemParameters.WorkArea.Width - 24);
        SetResourceReference(BackgroundProperty, "Page");

        WindowChrome.SetWindowChrome(this, new WindowChrome
        {
            CaptionHeight = 36,
            ResizeBorderThickness = new Thickness(6),
            GlassFrameThickness = new Thickness(0, 0, 0, 1),
            CornerRadius = new CornerRadius(0),
            UseAeroCaptionButtons = false,
        });

        Shell = new Shell(model);
        Content = Shell;
        // A maximised window with its own chrome hangs over the screen's edges by the width of its border.
        StateChanged += (_, _) => Shell.Margin = WindowState == WindowState.Maximized ? new Thickness(7) : default;
        Closing += Hide;
    }

    public Shell Shell { get; }
    public bool AllowClose { get; set; }

    /// <summary>Told once that closing is not quitting.</summary>
    public event Action? HiddenForTheFirstTime;

    public void Open()
    {
        Show();
        if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
        Activate();
        // Windows ignores Activate from a program that is not in front; this it honours.
        Topmost = true;
        Topmost = false;
        Focus();
    }

    private void Hide(object? sender, CancelEventArgs e)
    {
        if (AllowClose) return;
        e.Cancel = true;
        Hide();
        var p = _model.Agent.Preferences;
        if (p.ToldAboutTray) return;
        p.ToldAboutTray = true;
        p.Save();
        HiddenForTheFirstTime?.Invoke();
    }
}
