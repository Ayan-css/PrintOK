using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Threading;
using PrintOk.Agent.Tray.App;

namespace PrintOk.Agent.Tray.Views;

public partial class SetupView : UserControl
{
    private const string CodeHelp = "Eight letters and numbers. A code works once and lasts 15 minutes.";
    private readonly Shell _shell;
    private readonly AgentModel _model;
    private bool _tidying;

    public SetupView(Shell shell, AgentModel model)
    {
        _shell = shell;
        _model = model;
        DataContext = model;
        InitializeComponent();
        Step(1);
        // Removed from the dashboard rather than never connected: say so.
        if (model.Agent.Settings.IsConfigured && model.Agent.Status.LastError is { } why) CodeNote.Text = why;
        List.Picked += (_, problem) => { if (problem is not null) _shell.Tell(problem); };
    }

    public void Step(int step)
    {
        CodeStep.Visibility = step == 1 ? Visibility.Visible : Visibility.Collapsed;
        PrinterStep.Visibility = step == 2 ? Visibility.Visible : Visibility.Collapsed;
        TestStep.Visibility = step == 3 ? Visibility.Visible : Visibility.Collapsed;
        DoneStep.Visibility = step == 4 ? Visibility.Visible : Visibility.Collapsed;
        StepText.Text = step > 3 ? "Done" : $"Step {step} of 3";
        Fill(Bar2, step >= 2);
        Fill(Bar3, step >= 3);
        // Up for the test, so the page can be seen coming out of the drawn printer too.
        Front.IsOpen = step >= 3;
        Front.SlateText = step == 4 ? "Open" : "Testing";

        if (step == 1) Dispatcher.BeginInvoke(() => Code.Focus(), DispatcherPriority.Input);
        if (step == 2) _model.ReadPrinters();
        if (step == 3) { AskForTest(); }
        if (step == 4) ReadAutostart();
    }

    private static void Fill(Border bar, bool on) => bar.SetResourceReference(Border.BackgroundProperty, on ? "Accent" : "Line");

    // --- 1. The code ------------------------------------------------------------

    private void CodeChanged(object sender, TextChangedEventArgs e)
    {
        if (_tidying) return;
        // XXXX-XXXX as it is typed. A pasted command line is left alone for the parser to read.
        string typed = Code.Text;
        string bare = new(typed.Where(char.IsLetterOrDigit).ToArray());
        if (bare.Length > 8 || typed.Any(c => !char.IsLetterOrDigit(c) && c != '-' && c != ' ')) return;
        string tidy = bare.Length > 4 ? bare[..4] + "-" + bare[4..] : bare;
        if (tidy == typed) return;
        int fromEnd = typed.Length - Code.CaretIndex;
        _tidying = true;
        Code.Text = tidy;
        Code.CaretIndex = Math.Max(0, tidy.Length - fromEnd);
        _tidying = false;
    }

    private void CodeKey(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.Enter && ConnectButton.IsEnabled) Connect(sender, e);
    }

    private async void Connect(object sender, RoutedEventArgs e)
    {
        ConnectButton.IsEnabled = false;
        ConnectButton.Content = "Connecting";
        Note(CodeHelp, wrong: false);
        string? problem;
        try { problem = await _model.Agent.PairAsync(Code.Text); }
        catch (Exception) { problem = "Something went wrong while connecting. Try the same code again."; }
        ConnectButton.Content = "Connect";
        ConnectButton.IsEnabled = true;

        if (problem is not null)
        {
            Note(problem, wrong: true);
            Code.SelectAll();
            Code.Focus();
            return;
        }
        _model.Refresh();
        Step(2);
    }

    private void Note(string text, bool wrong)
    {
        CodeNote.Text = text;
        CodeNote.SetResourceReference(TextBlock.ForegroundProperty, wrong ? "AccentText" : "Ink3");
    }

    private void Dashboard(object sender, RoutedEventArgs e) => Open.Link(Open.Dashboard);
    private void Register(object sender, RoutedEventArgs e) => Open.Link(Open.Site + "/register");

    // --- 2. The printer -----------------------------------------------------------

    private void PrinterChosen(object sender, RoutedEventArgs e) => Step(3);

    // --- 3. The page --------------------------------------------------------------

    private void AskForTest()
    {
        TestTitle.Text = "Print a test page";
        TestText.Text = $"One sheet on {_model.PrinterName}, so you know it works before a customer is standing there.";
        TestButton.Visibility = SkipButton.Visibility = Visibility.Visible;
        TestAnswers.Visibility = Visibility.Collapsed;
        TestButton.IsEnabled = true;
        TestButton.Content = "Print it";
    }

    private async void PrintTest(object sender, RoutedEventArgs e)
    {
        TestButton.IsEnabled = false;
        TestButton.Content = "Sending to the printer";
        Front.IsPrinting = true;
        bool sent = await _model.Agent.PrintTestAsync(_model.PrinterName);
        Front.IsPrinting = false;
        if (!sent)
        {
            AskForTest();
            TestText.Text = $"{_model.PrinterName} did not take the page. Check that it is on, connected and has paper, then print it again.";
            return;
        }
        TestTitle.Text = "Did it come out?";
        TestText.Text = $"The page is with {_model.PrinterName}. Give it a few seconds to warm up.";
        TestButton.Visibility = SkipButton.Visibility = Visibility.Collapsed;
        TestAnswers.Visibility = Visibility.Visible;
    }

    private void CameOut(object sender, RoutedEventArgs e) => Step(4);
    private void AnotherPrinter(object sender, RoutedEventArgs e) => Step(2);

    // --- Open ---------------------------------------------------------------------

    private async void ReadAutostart() => Autostart.IsChecked = await Task.Run(_model.Agent.StartsWithWindows);

    private async void ToggleAutostart(object sender, RoutedEventArgs e)
    {
        bool on = Autostart.IsChecked == true;
        if (!await Task.Run(() => _model.Agent.SetStartsWithWindows(on))) _shell.Tell("Windows did not allow it. Ask whoever manages this PC.");
        ReadAutostart();
    }

    private void Finish(object sender, RoutedEventArgs e) => _shell.EndSetup();
}
