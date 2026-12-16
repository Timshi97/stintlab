using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Stintlab;

/// <summary>
/// Hosts the Stintlab page in WebView2. The page and its assets are embedded in the exe and
/// served from https://app.stintlab/ (a stable origin, so localStorage settings persist).
/// Telemetry files are streamed from https://app.stintlab/__file?p=… – only .ibt files in the
/// configured telemetry folder and files passed on the command line are served.
/// </summary>
sealed class MainForm : Form
{
    const string Origin = "https://app.stintlab/";

    static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull,
    };

    static readonly Dictionary<string, string> Mime = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8", [".js"] = "text/javascript; charset=utf-8",
        [".css"] = "text/css; charset=utf-8", [".json"] = "application/json", [".woff2"] = "font/woff2",
        [".svg"] = "image/svg+xml", [".png"] = "image/png", [".ico"] = "image/x-icon",
        [".webmanifest"] = "application/manifest+json",
    };

    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly AppConfig cfg = AppConfig.Load();
    readonly HashSet<string> extraAllowed = new(StringComparer.OrdinalIgnoreCase);
    readonly string[] startupPaths;
    readonly System.Windows.Forms.Timer folderTick = new() { Interval = 1500 };
    // serve the UI from disk while developing: STINTLAB_WWWROOT lists folders separated by ';', e.g. "wwwroot;..\web"
    readonly string[] devRoots = (Environment.GetEnvironmentVariable("STINTLAB_WWWROOT") ?? "")
        .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
        .Select(d => Path.TrimEndingDirectorySeparator(Path.GetFullPath(d)) + Path.DirectorySeparatorChar).ToArray();
    FileSystemWatcher? watcher;

    public MainForm(string[] args)
    {
        Text = "Stintlab";
        Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath ?? Application.ExecutablePath);
        MinimumSize = new Size(820, 560);
        BackColor = Color.FromArgb(0x17, 0x15, 0x13);
        startupPaths = args.Where(a => File.Exists(a)).Select(Path.GetFullPath).ToArray();
        foreach (var p in startupPaths) extraAllowed.Add(p);

        RestoreWindow();
        web.DefaultBackgroundColor = BackColor;
        Controls.Add(web);

        // throttle folder notifications: iRacing writes the running .ibt constantly
        folderTick.Tick += (_, _) => { folderTick.Stop(); PostEvent("folderChanged"); };
    }

    // ---------------------------------------------------------------- startup
    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        ApplyDarkTitleBar();
        try
        {
            var userData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Stintlab", "WebView2");
            var env = await CoreWebView2Environment.CreateAsync(null, userData);
            await web.EnsureCoreWebView2Async(env);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show(this,
                "Stintlab braucht die Microsoft-Edge-WebView2-Runtime.\nStintlab needs the Microsoft Edge WebView2 Runtime.\n\nhttps://developer.microsoft.com/microsoft-edge/webview2/",
                "Stintlab", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
            return;
        }

        var core = web.CoreWebView2;
#if DEBUG
        core.Settings.AreDevToolsEnabled = true;
#else
        core.Settings.AreDevToolsEnabled = Environment.GetEnvironmentVariable("STINTLAB_DEVTOOLS") == "1";
#endif
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;

        core.AddWebResourceRequestedFilter(Origin + "*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += OnResourceRequested;
        core.WebMessageReceived += OnWebMessage;
        core.NewWindowRequested += (_, a) => { a.Handled = true; OpenExternal(a.Uri); };
        core.NavigationStarting += (_, a) =>
        {
            // never navigate away from the app (e.g. a file dropped outside the drop handlers)
            if (!a.Uri.StartsWith(Origin, StringComparison.OrdinalIgnoreCase)) { a.Cancel = true; OpenExternal(a.Uri); }
        };

        StartWatcher();
        core.Navigate(Origin + "index.html");
    }

    // ---------------------------------------------------------------- resources
    void OnResourceRequested(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var env = web.CoreWebView2.Environment;
        var uri = new Uri(e.Request.Uri);

        if (uri.AbsolutePath == "/__file")
        {
            var p = QueryValue(uri, "p");
            if (p is null || !IsServable(p)) { e.Response = env.CreateWebResourceResponse(null, 403, "Forbidden", ""); return; }
            try
            {
                var fs = new FileStream(Path.GetFullPath(p), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 20, FileOptions.SequentialScan);
                e.Response = env.CreateWebResourceResponse(fs, 200, "OK",
                    "Content-Type: application/octet-stream\r\nCache-Control: no-store");
            }
            catch (Exception ex) when (ex is FileNotFoundException or DirectoryNotFoundException)
            { e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", ""); }
            catch (Exception)
            { e.Response = env.CreateWebResourceResponse(null, 409, "Locked", ""); }
            return;
        }

        var rel = Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/'));
        if (rel.Length == 0) rel = "index.html";
        var stream = OpenAsset(rel);
        if (stream is null) { e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", ""); return; }
        var type = Mime.GetValueOrDefault(Path.GetExtension(rel), "application/octet-stream");
        e.Response = env.CreateWebResourceResponse(stream, 200, "OK", $"Content-Type: {type}\r\nCache-Control: no-cache");
    }

    // embedded UI files by served path ("wwwroot/fonts/fonts.css"); MSBuild names files in subfolders with '\'
    static readonly Dictionary<string, string> Assets = Assembly.GetExecutingAssembly().GetManifestResourceNames()
        .Where(n => n.StartsWith("wwwroot/", StringComparison.Ordinal))
        .ToDictionary(n => n.Replace('\\', '/'), n => n, StringComparer.OrdinalIgnoreCase);

    Stream? OpenAsset(string rel)
    {
        if (rel.Contains("..")) return null;
        if (devRoots.Length > 0)
        {
            // first folder that has the file wins (e.g. desktop\wwwroot, then web)
            foreach (var root in devRoots)
            {
                var full = Path.GetFullPath(Path.Combine(root, rel));
                // read into memory: the file is closed at once, so it can be edited while the app runs
                if (full.StartsWith(root, StringComparison.OrdinalIgnoreCase) && File.Exists(full)) return new MemoryStream(File.ReadAllBytes(full));
            }
            return null;
        }
        return Assets.TryGetValue("wwwroot/" + rel, out var name) ? Assembly.GetExecutingAssembly().GetManifestResourceStream(name) : null;
    }

    /// <summary>Only .ibt files directly in the telemetry folder, plus files given on the command line.</summary>
    bool IsServable(string path)
    {
        string full;
        try { full = Path.GetFullPath(path); } catch { return false; }
        lock (extraAllowed) if (extraAllowed.Contains(full)) return true;
        if (!string.Equals(Path.GetExtension(full), ".ibt", StringComparison.OrdinalIgnoreCase)) return false;
        var dir = Path.GetDirectoryName(full);
        return dir is not null && string.Equals(
            Path.TrimEndingDirectorySeparator(dir),
            Path.TrimEndingDirectorySeparator(Path.GetFullPath(cfg.EffectiveTelemetryDir)),
            StringComparison.OrdinalIgnoreCase);
    }

    static string? QueryValue(Uri uri, string key)
    {
        foreach (var part in uri.Query.TrimStart('?').Split('&'))
        {
            int i = part.IndexOf('=');
            if (i > 0 && part[..i] == key) return Uri.UnescapeDataString(part[(i + 1)..].Replace('+', ' '));
        }
        return null;
    }

    // ---------------------------------------------------------------- page → host messages
    async void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(Origin, StringComparison.OrdinalIgnoreCase)) return;
        JsonElement m;
        int id;
        string cmd;
        try
        {
            m = JsonDocument.Parse(e.WebMessageAsJson).RootElement;
            id = m.GetProperty("id").GetInt32();
            cmd = m.GetProperty("cmd").GetString() ?? "";
        }
        catch { return; }

        try
        {
            object? result = cmd switch
            {
                "init" => Init(),
                "listFolder" => await ListFolderAsync(),
                "chooseFolder" => ChooseFolder(),
                "openFolder" => OpenFolder(),
                "saveFile" => SaveFile(m),
                _ => throw new InvalidOperationException("Unknown command: " + cmd),
            };
            Reply(new { id, ok = true, result });
        }
        catch (Exception ex)
        {
            Reply(new { id, ok = false, error = ex.Message });
        }
    }

    void Reply(object payload)
    {
        if (web.CoreWebView2 is null || IsDisposed) return;
        web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(payload, Json));
    }

    void PostEvent(string name, object? data = null) => Reply(new { @event = name, data });

    object Init() => new
    {
        telemetryDir = cfg.EffectiveTelemetryDir,
        defaultDir = AppConfig.DefaultTelemetryDir,
        version = Application.ProductVersion,
        startup = startupPaths.Select(p => new { path = p, name = Path.GetFileName(p), size = new FileInfo(p).Length }),
    };

    async Task<object> ListFolderAsync()
    {
        var dir = cfg.EffectiveTelemetryDir;
        if (!Directory.Exists(dir)) return new { dir, exists = false, files = Array.Empty<IbtInfo>() };
        var files = await Task.Run(() =>
            new DirectoryInfo(dir).EnumerateFiles("*.ibt", SearchOption.TopDirectoryOnly)
                .AsParallel().WithDegreeOfParallelism(4)
                .Select(IbtHeader.Read)
                .OrderByDescending(f => f.Date ?? f.Mtime)
                .ToList());
        return new { dir, exists = true, files };
    }

    string? ChooseFolder()
    {
        var current = cfg.EffectiveTelemetryDir;
        using var dlg = new FolderBrowserDialog
        {
            Description = "iRacing-Telemetrie-Ordner wählen / Choose the iRacing telemetry folder",
            UseDescriptionForTitle = true,
            ShowNewFolderButton = false,
            InitialDirectory = Directory.Exists(current) ? current : Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
        };
        if (dlg.ShowDialog(this) != DialogResult.OK) return null;
        cfg.TelemetryDir = string.Equals(dlg.SelectedPath, AppConfig.DefaultTelemetryDir, StringComparison.OrdinalIgnoreCase) ? null : dlg.SelectedPath;
        cfg.Save();
        StartWatcher();
        return cfg.EffectiveTelemetryDir;
    }

    bool OpenFolder()
    {
        var dir = cfg.EffectiveTelemetryDir;
        if (!Directory.Exists(dir)) throw new DirectoryNotFoundException(dir);
        Process.Start(new ProcessStartInfo("explorer.exe", $"\"{dir}\"") { UseShellExecute = true });
        return true;
    }

    string? SaveFile(JsonElement m)
    {
        var name = m.TryGetProperty("filename", out var fn) ? fn.GetString() ?? "stintlab" : "stintlab";
        name = string.Concat(name.Split(Path.GetInvalidFileNameChars()));
        var ext = Path.GetExtension(name).ToLowerInvariant();
        using var dlg = new SaveFileDialog
        {
            FileName = name,
            Filter = ext switch
            {
                ".pdf" => "PDF (*.pdf)|*.pdf",
                ".json" => "Stintlab-Session (*.json)|*.json",
                _ => "*.*|*.*",
            },
            InitialDirectory = Directory.Exists(cfg.LastSaveDir) ? cfg.LastSaveDir : Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
            OverwritePrompt = true,
        };
        if (dlg.ShowDialog(this) != DialogResult.OK) return null;

        if (m.TryGetProperty("base64", out var b64)) File.WriteAllBytes(dlg.FileName, Convert.FromBase64String(b64.GetString() ?? ""));
        else File.WriteAllText(dlg.FileName, m.TryGetProperty("text", out var t) ? t.GetString() ?? "" : "");

        cfg.LastSaveDir = Path.GetDirectoryName(dlg.FileName);
        cfg.Save();
        return dlg.FileName;
    }

    // ---------------------------------------------------------------- folder watcher
    void StartWatcher()
    {
        watcher?.Dispose();
        watcher = null;
        var dir = cfg.EffectiveTelemetryDir;
        if (!Directory.Exists(dir)) return;
        try
        {
            watcher = new FileSystemWatcher(dir, "*.ibt")
            {
                NotifyFilter = NotifyFilters.FileName | NotifyFilters.Size | NotifyFilters.LastWrite,
                SynchronizingObject = this,
            };
            FileSystemEventHandler h = (_, _) => { if (!folderTick.Enabled) folderTick.Start(); };
            watcher.Created += h; watcher.Deleted += h; watcher.Changed += h;
            watcher.Renamed += (_, _) => { if (!folderTick.Enabled) folderTick.Start(); };
            watcher.EnableRaisingEvents = true;
        }
        catch { watcher = null; /* e.g. network folder without notifications: manual refresh still works */ }
    }

    // ---------------------------------------------------------------- window
    void RestoreWindow()
    {
        if (cfg.Bounds is { Length: 4 } b && b[2] >= MinimumSize.Width && b[3] >= MinimumSize.Height)
        {
            var r = new Rectangle(b[0], b[1], b[2], b[3]);
            if (Screen.AllScreens.Any(s => s.WorkingArea.IntersectsWith(r)))
            {
                StartPosition = FormStartPosition.Manual;
                Bounds = r;
                if (cfg.Maximized) WindowState = FormWindowState.Maximized;
                return;
            }
        }
        StartPosition = FormStartPosition.CenterScreen;
        var wa = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1600, 1000);
        Size = new Size(Math.Min(1400, wa.Width - 40), Math.Min(940, wa.Height - 40));
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        var r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
        cfg.Bounds = [r.X, r.Y, r.Width, r.Height];
        cfg.Maximized = WindowState == FormWindowState.Maximized;
        cfg.Save();
        watcher?.Dispose();
        base.OnFormClosing(e);
    }

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    void ApplyDarkTitleBar()
    {
        try
        {
            using var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
            if (key?.GetValue("AppsUseLightTheme") is int light && light == 0)
            {
                int on = 1;
                DwmSetWindowAttribute(Handle, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, ref on, sizeof(int));
            }
        }
        catch { }
    }

    static void OpenExternal(string uri)
    {
        if (uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
            try { Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true }); } catch { }
    }
}
