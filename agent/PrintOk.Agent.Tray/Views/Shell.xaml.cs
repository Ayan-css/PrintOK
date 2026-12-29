using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Threading;
using PrintOk.Agent.Tray.App;

namespace PrintOk.Agent.Tray.Views;

public partial class Shell : UserControl
{
    private readonly AgentModel _model;
    private readonly Dictionary<string, (RadioButton Button, Func<UserControl> Make)> _pages = new();
    private readonly Dictionary<string, UserControl> _made = new();
    private readonly DispatcherTimer _noticeEnds = new();
    private TaskCompletionSource<bool>? _answer;
    private string? _phrase;

    public Shell(AgentModel model)
    {
        _model = model;
        DataContext = model;
        InitializeComponent();

        Add("Home", "LayoutDashboard", () => new HomePage(this, _model));
        Add("Jobs", "FileText", () => new JobsPage(this, _model));
        Add("Printer", "Printer", () => new PrinterPage(this, _model));
        Add("Activity", "List", () => new ActivityPage(this, _model));
        Add("Settings", "Settings", () => new SettingsPage(this, _model));
        Add("Help", "LifeBuoy", () => new HelpPage(this, _model));

        _noticeEnds.Tick += (_, _) => { _noticeEnds.Stop(); Notice.Visibility = Visibility.Collapsed; };
        model.PropertyChanged += (_, e) =>
        {
            if (e.PropertyName == nameof(AgentModel.IsConnectedToShop) && !model.IsConnectedToShop) StartSetup();
        };

        Go("Home");
        if (!model.IsConnectedToShop) StartSetup();
    }

    public string Current { get; private set; } = "";

    private void Add(string name, string icon, Func<UserControl> make)
    {
        var button = new RadioButton
        {
            Style = (Style)FindResource("Nav"),
            Content = name,
            Tag = (Geometry)FindResource("Icon." + icon),
            Margin = new Thickness(0, 0, 0, 4),
        };
        button.Checked += (_, _) => Go(name);
        _pages[name] = (button, make);
        Nav.Children.Add(button);
    }

    public UserControl Go(string name)
    {
        var (button, make) = _pages[name];
        if (!_made.TryGetValue(name, out var page)) page = _made[name] = make();
        Current = name;
        Page.Content = page;
        button.IsChecked = true;
        return page;
    }

    /// <summary>Home's "Find the problem" goes straight to the answer.</summary>
    public void FindTheProblem() => _ = ((HelpPage)Go("Help")).CheckAsync();

    // --- First run --------------------------------------------------------------

    public SetupView? Steps => Setup.Content as SetupView;

    public void StartSetup()
    {
        if (Setup.Content is SetupView) return;
        Setup.Content = new SetupView(this, _model);
        Main.Visibility = Visibility.Collapsed;
    }

    public void EndSetup()
    {
        Setup.Content = null;
        Main.Visibility = Visibility.Visible;
        Go("Home");
    }

    // --- News and questions -----------------------------------------------------

    public void Tell(string text, double seconds = 5)
    {
        NoticeText.Text = text;
        Notice.Visibility = Visibility.Visible;
        _noticeEnds.Stop();
        _noticeEnds.Interval = TimeSpan.FromSeconds(seconds);
        _noticeEnds.Start();
    }

    /// <param name="phrase">A word to type first, for the one thing that stops a shop trading.</param>
    public Task<bool> AskAsync(string title, string body, string yes, string no = "Cancel", string? phrase = null)
    {
        _answer?.TrySetResult(false);
        _answer = new TaskCompletionSource<bool>();
        _phrase = phrase;
        QuestionTitle.Text = title;
        QuestionBody.Text = body;
        YesButton.Content = yes;
        NoButton.Content = no;
        PhrasePart.Visibility = phrase is null ? Visibility.Collapsed : Visibility.Visible;
        PhraseLabel.Text = $"Type {phrase} to go ahead";
        Phrase.Text = "";
        YesButton.IsEnabled = phrase is null;
        Question.Visibility = Visibility.Visible;
        Dispatcher.BeginInvoke(() => (phrase is null ? (UIElement)NoButton : Phrase).Focus(), DispatcherPriority.Input);
        return _answer.Task;
    }

    private void PhraseChanged(object sender, TextChangedEventArgs e) =>
        YesButton.IsEnabled = _phrase is null || Phrase.Text.Trim().Equals(_phrase, StringComparison.OrdinalIgnoreCase);

    private void AnswerYes(object sender, RoutedEventArgs e) => Answer(true);
    private void AnswerNo(object sender, RoutedEventArgs e) => Answer(false);

    private void QuestionKey(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.Escape) { Answer(false); e.Handled = true; }
        else if (e.Key == Key.Enter && Phrase.IsKeyboardFocused && YesButton.IsEnabled) { Answer(true); e.Handled = true; }
    }

    private void Answer(bool yes)
    {
        Question.Visibility = Visibility.Collapsed;
        _answer?.TrySetResult(yes);
        _answer = null;
    }

    // --- The window's own buttons -----------------------------------------------

    private void Minimise(object sender, RoutedEventArgs e) { if (Window.GetWindow(this) is { } w) w.WindowState = WindowState.Minimized; }
    private void Maximise(object sender, RoutedEventArgs e)
    {
        if (Window.GetWindow(this) is { } w) w.WindowState = w.WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
    }
    private void CloseWindow(object sender, RoutedEventArgs e) => Window.GetWindow(this)?.Close();
}

/// <summary>Small things several pages need.</summary>
internal static class Open
{
    public const string Site = "https://printok.store";
    public const string Dashboard = Site + "/dashboard#agent";

    public static void Link(string address)
    {
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(address) { UseShellExecute = true }); }
        catch { /* no browser set up; nothing useful to add */ }
    }

    public static IEnumerable<T> All<T>(DependencyObject root) where T : DependencyObject
    {
        for (int i = 0; i < VisualTreeHelper.GetChildrenCount(root); i++)
        {
            var child = VisualTreeHelper.GetChild(root, i);
            if (child is T hit) yield return hit;
            foreach (var deeper in All<T>(child)) yield return deeper;
        }
    }
}
