using System.Collections.ObjectModel;
using System.Windows;
using System.Windows.Controls;
using PrintOk.Agent.Tray.App;
using PrintOk.WindowsPrintAgent.Services;

namespace PrintOk.Agent.Tray.Views;

public partial class HelpPage : UserControl
{
    private readonly Shell _shell;
    private readonly AgentModel _model;
    private bool _checking;

    public HelpPage(Shell shell, AgentModel model)
    {
        _shell = shell;
        _model = model;
        InitializeComponent();
    }

    private void CheckEverything(object sender, RoutedEventArgs e) => _ = CheckAsync();

    public async Task CheckAsync()
    {
        if (_checking) return;
        _checking = true;
        Run.IsEnabled = false;
        Verdict.Text = "Checking";
        VerdictNote.Text = "This takes a few seconds.";
        var rows = new ObservableCollection<CheckRow>();
        Results.ItemsSource = rows;
        try
        {
            await foreach (var check in _model.Agent.CheckUpAsync())
            {
                rows.Add(new CheckRow(check.Name, check.Result switch
                {
                    CheckResult.Passed => CheckTone.Good,
                    CheckResult.Failed => CheckTone.Bad,
                    _ => CheckTone.Look,
                }, check.Detail));
            }

            // The printer is looked at whatever happened above: it has its own ways to stop a shop.
            _model.ReadPrinters();
            await _model.AskPrinterAsync();
            rows.Add(_model.PrinterFix is { } fix
                ? new CheckRow("Printer", CheckTone.Bad, $"{_model.PrinterName}: {_model.PrinterState.ToLowerInvariant()}. {fix}")
                : new CheckRow("Printer", CheckTone.Good, $"{_model.PrinterName}: {_model.PrinterState.ToLowerInvariant()}."));
        }
        catch (Exception)
        {
            rows.Add(new CheckRow("The check itself", CheckTone.Look, "It stopped part-way. Try once more."));
        }

        int wrong = rows.Count(r => !r.IsGood);
        Verdict.Text = wrong == 0 ? "Everything is working" : wrong == 1 ? "One thing to look at" : $"{wrong} things to look at";
        VerdictNote.Text = wrong == 0
            ? "If an order still does not print, print a test page from the Printer page."
            : "What it means, and what to do, is written below.";
        Run.Content = "Check again";
        Run.IsEnabled = true;
        _checking = false;
    }

    private void Dashboard(object sender, RoutedEventArgs e) => Open.Link(Open.Dashboard);
    private void Email(object sender, RoutedEventArgs e) => Open.Link("mailto:support@printok.store?subject=Help%20with%20the%20PrintOk%20print%20agent");
    private void Activity(object sender, RoutedEventArgs e) => _shell.Go("Activity");
}
