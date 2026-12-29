using System.Windows;
using System.Windows.Controls;
using PrintOk.Agent.Tray.App;

namespace PrintOk.Agent.Tray.Views;

public partial class PrinterList : UserControl
{
    public PrinterList() => InitializeComponent();

    /// <summary>What happened after a printer was picked: its name, and the problem if it could not be saved.</summary>
    public event Action<string, string?>? Picked;

    private void Chosen(object sender, RoutedEventArgs e)
    {
        // Also raised as the list is drawn, for the one already in use.
        if (sender is not RadioButton { DataContext: PrinterRow { InUse: false } row } || DataContext is not AgentModel model) return;
        // The click is still being handled; replacing the list under it is not kind.
        Dispatcher.BeginInvoke(() => Picked?.Invoke(row.Name, model.UsePrinter(row.Name)));
    }

    private void Look(object sender, RoutedEventArgs e)
    {
        if (DataContext is not AgentModel model) return;
        model.ReadPrinters();
        _ = model.AskPrinterAsync();
    }

    private void AddPrinter(object sender, RoutedEventArgs e) => Open.Link("ms-settings:printers");
}
