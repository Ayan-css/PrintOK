using System.Windows;
using System.Windows.Controls;
using PrintOk.Agent.Tray.App;

namespace PrintOk.Agent.Tray.Views;

public partial class JobsPage : UserControl
{
    private readonly Shell _shell;
    private readonly AgentModel _model;

    public JobsPage(Shell shell, AgentModel model)
    {
        _shell = shell;
        _model = model;
        DataContext = model;
        InitializeComponent();
        FilterAll.IsChecked = true;
    }

    private void Filter(object sender, RoutedEventArgs e) => _model.JobFilter = (string)((RadioButton)sender).Tag;

    private async void Clear(object sender, RoutedEventArgs e)
    {
        if (!await _shell.AskAsync("Clear the job history?",
                "This removes the list and today’s totals from this PC. Your dashboard and your earnings are not touched.", "Clear history")) return;
        _model.Agent.Status.History.Clear();
        _model.Refresh();
        _shell.Tell("The history on this PC is cleared.");
    }
}
