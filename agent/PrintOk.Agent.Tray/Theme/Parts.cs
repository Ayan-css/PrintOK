using System.Globalization;
using System.Windows;
using System.Windows.Data;
using System.Windows.Documents;
using System.Windows.Media;

namespace PrintOk.Agent.Tray.Theme;

/// <summary>A line icon from Icons.xaml, in the colour of the text around it.</summary>
public sealed class Icon : FrameworkElement
{
    public static readonly DependencyProperty DataProperty = DependencyProperty.Register(
        nameof(Data), typeof(Geometry), typeof(Icon),
        new FrameworkPropertyMetadata(null, FrameworkPropertyMetadataOptions.AffectsRender));

    public static readonly DependencyProperty SizeProperty = DependencyProperty.Register(
        nameof(Size), typeof(double), typeof(Icon),
        new FrameworkPropertyMetadata(20d, FrameworkPropertyMetadataOptions.AffectsMeasure | FrameworkPropertyMetadataOptions.AffectsRender));

    public static readonly DependencyProperty ForegroundProperty = TextElement.ForegroundProperty.AddOwner(
        typeof(Icon), new FrameworkPropertyMetadata(Brushes.Black,
            FrameworkPropertyMetadataOptions.Inherits | FrameworkPropertyMetadataOptions.AffectsRender));

    public Geometry? Data { get => (Geometry?)GetValue(DataProperty); set => SetValue(DataProperty, value); }
    public double Size { get => (double)GetValue(SizeProperty); set => SetValue(SizeProperty, value); }
    public Brush Foreground { get => (Brush)GetValue(ForegroundProperty); set => SetValue(ForegroundProperty, value); }

    protected override Size MeasureOverride(Size available) => new(Size, Size);

    protected override void OnRender(DrawingContext dc)
    {
        if (Data is null) return;
        var pen = new Pen(Foreground, 2) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round, LineJoin = PenLineJoin.Round };
        dc.PushTransform(new ScaleTransform(Size / 24, Size / 24));
        dc.DrawGeometry(null, pen, Data);
        dc.Pop();
    }
}

/// <summary>An icon and its words, for the inside of a button.</summary>
public sealed class IconLabel : System.Windows.Controls.StackPanel
{
    private readonly Icon _icon = new() { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 10, 0) };
    private readonly System.Windows.Controls.TextBlock _text = new() { VerticalAlignment = VerticalAlignment.Center };

    public IconLabel()
    {
        Orientation = System.Windows.Controls.Orientation.Horizontal;
        Children.Add(_icon);
        Children.Add(_text);
    }

    public Geometry? Data { get => _icon.Data; set => _icon.Data = value; }

    public static readonly DependencyProperty TextProperty = DependencyProperty.Register(
        nameof(Text), typeof(string), typeof(IconLabel),
        new PropertyMetadata("", (d, e) => ((IconLabel)d)._text.Text = (string)e.NewValue));

    public string Text { get => (string)GetValue(TextProperty); set => SetValue(TextProperty, value); }
}

/// <summary>One line of a settings card. The control is its content.</summary>
public sealed class Setting : System.Windows.Controls.ContentControl
{
    public static readonly DependencyProperty LabelProperty = DependencyProperty.Register(nameof(Label), typeof(string), typeof(Setting));
    public static readonly DependencyProperty NoteProperty = DependencyProperty.Register(nameof(Note), typeof(string), typeof(Setting));
    public string? Label { get => (string?)GetValue(LabelProperty); set => SetValue(LabelProperty, value); }
    public string? Note { get => (string?)GetValue(NoteProperty); set => SetValue(NoteProperty, value); }
}

public sealed class HiddenWhenTrue : IValueConverter
{
    public object Convert(object value, Type t, object p, CultureInfo c) => value is true ? Visibility.Collapsed : Visibility.Visible;
    public object ConvertBack(object value, Type t, object p, CultureInfo c) => throw new NotSupportedException();
}

public sealed class Not : IValueConverter
{
    public object Convert(object value, Type t, object p, CultureInfo c) => value is not true;
    public object ConvertBack(object value, Type t, object p, CultureInfo c) => value is not true;
}

public sealed class ShownWhenText : IValueConverter
{
    public object Convert(object value, Type t, object p, CultureInfo c) =>
        string.IsNullOrWhiteSpace(value as string) ? Visibility.Collapsed : Visibility.Visible;
    public object ConvertBack(object value, Type t, object p, CultureInfo c) => throw new NotSupportedException();
}

/// <summary>Light, dark, or whatever Windows is set to.</summary>
public static class Look
{
    private static ResourceDictionary? _palette;
    private static string _choice = "system";
    private static bool _watching;

    public static bool IsDark { get; private set; }

    public static void LoadControls(Application app)
    {
        foreach (string file in new[] { "Icons", "Controls" }) app.Resources.MergedDictionaries.Add(Dictionary(file));
    }

    /// <param name="choice">"light", "dark" or "system".</param>
    public static void Apply(string? choice)
    {
        _choice = choice is "light" or "dark" ? choice : "system";
        IsDark = _choice == "dark" || (_choice == "system" && WindowsIsDark());

        var next = Dictionary(IsDark ? "Dark" : "Light");
        var all = Application.Current.Resources.MergedDictionaries;
        all.Add(next);
        if (_palette is not null) all.Remove(_palette);
        _palette = next;

        if (_watching) return;
        _watching = true;
        Microsoft.Win32.SystemEvents.UserPreferenceChanged += (_, _) =>
        {
            if (_choice == "system" && WindowsIsDark() != IsDark)
                Application.Current?.Dispatcher.BeginInvoke(() => Apply("system"));
        };
    }

    private static ResourceDictionary Dictionary(string name) =>
        new() { Source = new Uri($"pack://application:,,,/PrintOkAgent;component/Theme/{name}.xaml") };

    private static bool WindowsIsDark()
    {
        try
        {
            return Microsoft.Win32.Registry.GetValue(
                @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1) is 0;
        }
        catch
        {
            return false;
        }
    }
}
