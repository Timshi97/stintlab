using System.Text.Json;

namespace Stintlab;

/// <summary>User settings of the desktop shell, stored in %APPDATA%\Stintlab\config.json.
/// (Analysis settings and profiles stay in the page's localStorage, as in the web version.)</summary>
sealed class AppConfig
{
    public string? TelemetryDir { get; set; }
    public string? LastSaveDir { get; set; }
    public int[]? Bounds { get; set; }   // x, y, width, height (normal window state)
    public bool Maximized { get; set; }

    public static string DataDir =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Stintlab");

    static string FilePath => Path.Combine(DataDir, "config.json");

    /// <summary>Documents\iRacing\telemetry – resolved via the shell, so a redirected
    /// (e.g. OneDrive) Documents folder is found too.</summary>
    public static string DefaultTelemetryDir =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "iRacing", "telemetry");

    public string EffectiveTelemetryDir =>
        string.IsNullOrWhiteSpace(TelemetryDir) ? DefaultTelemetryDir : TelemetryDir;

    public static AppConfig Load()
    {
        try { return JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(FilePath)) ?? new(); }
        catch { return new(); }
    }

    public void Save()
    {
        try
        {
            Directory.CreateDirectory(DataDir);
            File.WriteAllText(FilePath, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch { /* settings are a convenience; never crash on them */ }
    }
}
