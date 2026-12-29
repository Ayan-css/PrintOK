using System.Windows;
using System.Windows.Controls;
using PrintOk.Agent.Tray.App;

namespace PrintOk.Agent.Tray.Views;

public partial class HomePage : UserControl
{
    private readonly Shell _shell;
    private readonly AgentModel _model;

    public HomePage(Shell shell, AgentModel model)
    {
        _shell = shell;
        _model = model;
        DataContext = model;
        InitializeComponent();
    }

    private void Pause(object sender, RoutedEventArgs e) => _model.TogglePause();
    private void FindProblem(object sender, RoutedEventArgs e) => _shell.FindTheProblem();
    private void AllJobs(object sender, RoutedEventArgs e) => _shell.Go("Jobs");
    private void OpenPrinter(object sender, RoutedEventArgs e) => _shell.Go("Printer");
    private void UpdateNow(object sender, RoutedEventArgs e) => _ = _model.InstallUpdateAsync();

    private void Approve(object sender, RoutedEventArgs e) => Decide(sender, true);

    private async void Reject(object sender, RoutedEventArgs e)
    {
        if ((sender as FrameworkElement)?.DataContext is not CashRow row) return;
        if (await _shell.AskAsync($"Reject order {row.Token}?", "It will not print, and the order closes for the customer. This cannot be undone.", "Reject order", "Keep it"))
            Decide(sender, false);
    }

    private async void Decide(object sender, bool approve)
    {
        if (sender is not Button { DataContext: CashRow row } button) return;
        button.IsEnabled = false;
        bool ok = await _model.DecideCashAsync(row.Id, approve);
        button.IsEnabled = true;
        _shell.Tell(!ok ? $"Order {row.Token} could not be updated. Try again, or use the dashboard."
            : approve ? $"Order {row.Token} is on its way to the printer." : $"Order {row.Token} was rejected.");
    }
}
