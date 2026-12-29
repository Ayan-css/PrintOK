using System.Windows;
using System.Windows.Controls;
using PrintOk.Agent.Tray.App;
using PrintOk.Agent.Tray.Theme;

namespace PrintOk.Agent.Tray.Views;

public partial class SettingsPage : UserControl
{
    private readonly Shell _shell;
    private readonly AgentModel _model;

    public SettingsPage(Shell shell, AgentModel model)
    {
        _shell = shell;
        _model = model;
        DataContext = model;
        InitializeComponent();
        IsVisibleChanged += (_, _) => { if (IsVisible) Show(); };
    }

    private async void Show()
    {
        var p = _model.Agent.Preferences;
        Popups.IsChecked = p.Popups;
        Sounds.IsChecked = p.Sounds;
        LookSystem.IsChecked = p.Theme == "system";
        LookLight.IsChecked = p.Theme == "light";
        LookDark.IsChecked = p.Theme == "dark";
        // Asks the task scheduler, which starts a process.
        Autostart.IsChecked = await Task.Run(_model.Agent.StartsWithWindows);
    }

    private async void ToggleAutostart(object sender, RoutedEventArgs e)
    {
        bool on = Autostart.IsChecked == true;
        if (!on && !await _shell.AskAsync("Stop starting with Windows?",
                "After a restart, orders will not print until somebody opens PrintOk on this PC.", "Turn it off", "Keep it on"))
        {
            Autostart.IsChecked = true;
            return;
        }
        Autostart.IsEnabled = false;
        bool ok = await Task.Run(() => _model.Agent.SetStartsWithWindows(on));
        Autostart.IsChecked = await Task.Run(_model.Agent.StartsWithWindows);
        Autostart.IsEnabled = true;
        if (!ok) _shell.Tell("Windows did not allow it. Ask whoever manages this PC.");
    }

    private void KeepPreferences(object sender, RoutedEventArgs e)
    {
        var p = _model.Agent.Preferences;
        p.Popups = Popups.IsChecked == true;
        p.Sounds = Sounds.IsChecked == true;
        p.Save();
    }

    private void ChangeLook(object sender, RoutedEventArgs e)
    {
        var p = _model.Agent.Preferences;
        p.Theme = (string)((RadioButton)sender).Tag;
        p.Save();
        Look.Apply(p.Theme);
    }

    private async void CheckNow(object sender, RoutedEventArgs e)
    {
        CheckButton.IsEnabled = false;
        await _model.CheckForUpdateAsync();
        CheckButton.IsEnabled = true;
    }

    private void UpdateNow(object sender, RoutedEventArgs e) => _ = _model.InstallUpdateAsync();

    private async void Disconnect(object sender, RoutedEventArgs e)
    {
        // Typed, not clicked: a counter PC is touched by many hands, and this is
        // the one button here that stops a shop trading.
        if (!await _shell.AskAsync("Disconnect this PC?",
                "Customers’ orders will stop printing here straight away. To print again you will need a new code from your dashboard.",
                "Disconnect", "Keep it connected", phrase: "DISCONNECT")) return;
        _model.Agent.Forget();
        _model.Refresh();
    }
}
