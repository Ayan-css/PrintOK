using System.Windows;
using PrintOk.Agent.Tray.App;

namespace PrintOk.Agent.Tray.Views;

/// <summary>
/// "Has this customer paid?", bottom right, without taking the keyboard: the
/// person at the counter may be halfway through typing something else, and an
/// Enter meant for that must not print an order nobody paid for.
/// </summary>
public partial class CashPopup : Window
{
    private readonly AgentModel _model;
    private readonly CashRow _row;

    public CashPopup(AgentModel model, CashRow row)
    {
        _model = model;
        _row = row;
        DataContext = row;
        InitializeComponent();
        SizeChanged += (_, _) =>
        {
            var area = SystemParameters.WorkArea;
            Left = area.Right - ActualWidth - 4;
            Top = area.Bottom - ActualHeight - 4;
        };
    }

    /// <summary>Set when somebody answered, for the notification that follows.</summary>
    public bool? Approved { get; private set; }

    private void Approve(object sender, RoutedEventArgs e) => Decide(true);
    private void RejectForSure(object sender, RoutedEventArgs e) => Decide(false);
    private void Later(object sender, RoutedEventArgs e) => Close();
    private void Reject(object sender, RoutedEventArgs e) => Ask(true);
    private void BackOut(object sender, RoutedEventArgs e) => Ask(false);

    private void Ask(bool sure)
    {
        Choices.Visibility = sure ? Visibility.Collapsed : Visibility.Visible;
        Sure.Visibility = sure ? Visibility.Visible : Visibility.Collapsed;
    }

    private async void Decide(bool approve)
    {
        IsEnabled = false;
        bool ok = await _model.DecideCashAsync(_row.Id, approve);
        IsEnabled = true;
        if (ok) { Approved = approve; Close(); return; }
        Ask(false);
        Problem.Visibility = Visibility.Visible;
    }
}
