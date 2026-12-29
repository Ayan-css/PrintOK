using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Animation;

namespace PrintOk.Agent.Tray.Views;

/// <summary>
/// The shop, showing what the agent is doing: shutter up when orders can print,
/// down when they cannot, paper moving while they do.
/// </summary>
public partial class Shopfront : UserControl
{
    private const double Up = -214;

    public static readonly DependencyProperty ShopNameProperty = DependencyProperty.Register(nameof(ShopName), typeof(string), typeof(Shopfront),
        new PropertyMetadata("Your shop", (d, e) => ((Shopfront)d).SignText.Text = Short(e.NewValue as string)));
    public static readonly DependencyProperty IsOpenProperty = DependencyProperty.Register(nameof(IsOpen), typeof(bool), typeof(Shopfront),
        new PropertyMetadata(false, (d, _) => ((Shopfront)d).Move()));
    public static readonly DependencyProperty IsPrintingProperty = DependencyProperty.Register(nameof(IsPrinting), typeof(bool), typeof(Shopfront),
        new PropertyMetadata(false, (d, _) => ((Shopfront)d).Print()));
    public static readonly DependencyProperty SlateTextProperty = DependencyProperty.Register(nameof(SlateText), typeof(string), typeof(Shopfront),
        new PropertyMetadata("Open", (d, e) => ((Shopfront)d).Slate.Text = e.NewValue as string ?? ""));

    public string ShopName { get => (string)GetValue(ShopNameProperty); set => SetValue(ShopNameProperty, value); }
    public bool IsOpen { get => (bool)GetValue(IsOpenProperty); set => SetValue(IsOpenProperty, value); }
    public bool IsPrinting { get => (bool)GetValue(IsPrintingProperty); set => SetValue(IsPrintingProperty, value); }
    public string SlateText { get => (string)GetValue(SlateTextProperty); set => SetValue(SlateTextProperty, value); }

    public Shopfront()
    {
        InitializeComponent();
        ShutterUp.Y = 0;
        Lights.Opacity = 0.2;
        Board.Fill = Shut;
        SignText.Foreground = Brushes.White;
        // An animation nobody can see still costs a shop's old PC a repaint.
        IsVisibleChanged += (_, _) => Print();
    }

    private static readonly Brush Shut = new SolidColorBrush(Color.FromRgb(0x11, 0x11, 0x11));

    private static string Short(string? name) =>
        string.IsNullOrWhiteSpace(name) ? "Your shop" : name.Length > 34 ? name[..33] + "…" : name;

    private void Move()
    {
        bool still = !SystemParameters.ClientAreaAnimation;
        Board.Fill = IsOpen ? Brushes.White : Shut;
        SignText.Foreground = IsOpen ? Brushes.Black : Brushes.White;
        ShutterUp.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(IsOpen ? Up : 0, TimeSpan.FromSeconds(still ? 0 : 1.1))
        { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseInOut } });
        Lights.BeginAnimation(OpacityProperty, new DoubleAnimation(IsOpen ? 1 : 0.2, TimeSpan.FromSeconds(still ? 0 : 0.6)));
    }

    private void Print()
    {
        if (!IsPrinting || !IsVisible)
        {
            Feed.BeginAnimation(TranslateTransform.YProperty, null);
            Paper.Opacity = 0;
            return;
        }

        Paper.Opacity = 1;
        if (!SystemParameters.ClientAreaAnimation) { Feed.Y = 0; return; }

        var feed = new DoubleAnimationUsingKeyFrames { Duration = TimeSpan.FromSeconds(1.8), RepeatBehavior = RepeatBehavior.Forever };
        feed.KeyFrames.Add(new LinearDoubleKeyFrame(-26, KeyTime.FromPercent(0)));
        feed.KeyFrames.Add(new EasingDoubleKeyFrame(0, KeyTime.FromPercent(0.6), new QuadraticEase { EasingMode = EasingMode.EaseOut }));
        feed.KeyFrames.Add(new LinearDoubleKeyFrame(0, KeyTime.FromPercent(0.8)));
        feed.KeyFrames.Add(new LinearDoubleKeyFrame(30, KeyTime.FromPercent(1)));
        Feed.BeginAnimation(TranslateTransform.YProperty, feed);
    }
}
