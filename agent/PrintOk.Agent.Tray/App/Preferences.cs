using System.Text.Json;

namespace PrintOk.Agent.Tray.App;

/// <summary>
/// How this window looks and sounds, which belongs to the person at the PC and
/// not to the agent. Kept apart from appsettings.json: that file decides where
/// customers' documents go, and a theme toggle has no business rewriting it.
/// </summary>
public sealed class Preferences
{
    public string Theme { get; set; } = "system";
    public bool Sounds { get; set; } = true;
    public bool Popups { get; set; } = true;
    /// <summary>Said once, the first time the window is closed.</summary>
    public bool ToldAboutTray { get; set; }

    private string? _path;

    public static Preferences Load(string? path)
    {
        Preferences? kept = null;
        try
        {
            if (path is not null && File.Exists(path)) kept = JsonSerializer.Deserialize<Preferences>(File.ReadAllText(path));
        }
        catch
        {
            // Unreadable preferences are the defaults, not a reason to stop.
        }
        kept ??= new Preferences();
        kept._path = path;
        return kept;
    }

    public void Save()
    {
        if (_path is null) return;
        try { File.WriteAllText(_path, JsonSerializer.Serialize(this)); }
        catch { /* the choice still holds until the app closes */ }
    }
}
