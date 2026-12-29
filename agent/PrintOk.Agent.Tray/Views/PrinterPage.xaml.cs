using System.Windows;
using System.Windows.Controls;
using PrintOk.Agent.Tray.App;

namespace PrintOk.Agent.Tray.Views;

public partial class PrinterPage : UserControl
{
    private readonly Shell _shell;
    private readonly AgentModel _model;

    public PrinterPage(Shell shell, AgentModel model)
    {
        _shell = shell;
        _model = model;
        DataContext = model;
        InitializeComponent();
        List.Picked += (name, problem) => _shell.Tell(problem ?? $"Orders now print on {name}.");
    }

    private async void PrintTest(object sender, RoutedEventArgs e)
    {
        TestButton.IsEnabled = false;
        TestLabel.Text = "Sending";
        bool sent = await _model.Agent.PrintTestAsync(_model.PrinterName);
        TestLabel.Text = "Print a test page";
        // The style's binding was replaced by the line above, so put the value back by hand.
        TestButton.IsEnabled = _model.HasPrinter;
        _shell.Tell(sent
            ? "Test page sent. It should be out in a few seconds."
            : "The printer did not take the page. Check that it is on and has paper, then try again.", 7);
        _ = _model.AskPrinterAsync();
    }
}
