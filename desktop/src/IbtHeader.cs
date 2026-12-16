using System.Buffers.Binary;
using System.Collections.Concurrent;
using System.Text;
using System.Text.RegularExpressions;

namespace Stintlab;

/// <summary>What the file list shows for one .ibt file. Only the header and the session
/// string are read (a few KB), not the telemetry samples.</summary>
sealed record IbtInfo(
    string Path, string Name, long Size, long Mtime,
    long? Date, string? Car, string? Track, string? TrackCfg, double? Duration, string? Error);

static partial class IbtHeader
{
    static readonly Encoding Win1252;
    static readonly ConcurrentDictionary<string, IbtInfo> Cache = new(StringComparer.OrdinalIgnoreCase);

    static IbtHeader()
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        Win1252 = Encoding.GetEncoding(1252); // same decoding as the page's parser
    }

    public static IbtInfo Read(FileInfo fi)
    {
        long mtime = new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeMilliseconds();
        if (Cache.TryGetValue(fi.FullName, out var c) && c.Size == fi.Length && c.Mtime == mtime && c.Error != "locked")
            return c;
        var info = Parse(fi, mtime);
        Cache[fi.FullName] = info;
        return info;
    }

    static IbtInfo Parse(FileInfo fi, long mtime)
    {
        var bare = new IbtInfo(fi.FullName, fi.Name, fi.Length, mtime, null, null, null, null, null, null);
        try
        {
            using var fs = new FileStream(fi.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 4096);
            if (fs.Length < 144) return bare with { Error = "short" };
            Span<byte> h = stackalloc byte[144];
            fs.ReadExactly(h);

            // irsdk_header (112 bytes) followed by irsdk_diskSubHeader
            int ver = BinaryPrimitives.ReadInt32LittleEndian(h);
            int infoLen = BinaryPrimitives.ReadInt32LittleEndian(h[16..]);
            int infoOff = BinaryPrimitives.ReadInt32LittleEndian(h[20..]);
            if (ver < 1 || ver > 9) return bare with { Error = "format" };
            long startDate = BinaryPrimitives.ReadInt64LittleEndian(h[112..]);
            double t0 = BinaryPrimitives.ReadDoubleLittleEndian(h[120..]);
            double t1 = BinaryPrimitives.ReadDoubleLittleEndian(h[128..]);

            string yaml = "";
            if (infoLen > 0 && infoLen < 16_000_000 && infoOff >= 144 && infoOff + (long)infoLen <= fs.Length)
            {
                var buf = new byte[infoLen];
                fs.Position = infoOff;
                fs.ReadExactly(buf);
                int end = Array.IndexOf(buf, (byte)0);
                yaml = Win1252.GetString(buf, 0, end >= 0 ? end : buf.Length);
            }

            double dur = t1 - t0;
            return bare with
            {
                Date = startDate > 0 ? startDate * 1000 : null,
                Duration = double.IsFinite(dur) && dur > 0 && dur < 7 * 86400 ? Math.Round(dur, 1) : null,
                Track = Get(yaml, "TrackDisplayName") ?? Get(yaml, "TrackName"),
                TrackCfg = Get(yaml, "TrackConfigName"),
                Car = DriverCar(yaml),
            };
        }
        catch (IOException) { return bare with { Error = "locked" }; }
        catch (UnauthorizedAccessException) { return bare with { Error = "locked" }; }
    }

    // --- minimal lookups in the iRacing session string, mirroring the page's yGet() ---
    static string? Get(string y, string key, int from = 0)
    {
        var m = new Regex(@"^\s*" + Regex.Escape(key) + @":\s*(.*)$", RegexOptions.Multiline).Match(y, from);
        if (!m.Success) return null;
        var v = m.Groups[1].Value.Trim();
        if (v.Length >= 2 && (v[0] == '"' && v[^1] == '"' || v[0] == '\'' && v[^1] == '\'')) v = v[1..^1].Trim();
        return v.Length > 0 ? v : null;
    }

    static string? DriverCar(string y)
    {
        if (!int.TryParse(Get(y, "DriverCarIdx"), out int idx)) return null;
        // the driver list lives in DriverInfo; a bare "Drivers:" would first match "MinDrivers:" in
        // WeekendInfo, and session results also contain "- CarIdx:" entries (without car names)
        int dInfo = y.IndexOf("DriverInfo:", StringComparison.Ordinal);
        int di = y.IndexOf("Drivers:", Math.Max(dInfo, 0), StringComparison.Ordinal);
        if (di < 0) return null;
        var parts = CarIdxSplit().Split(y[di..]);
        foreach (var p in parts.Skip(1))
        {
            var m = LeadingInt().Match(p);
            if (m.Success && int.Parse(m.Value) == idx && (Get(p, "CarScreenName") ?? Get(p, "CarPath")) is { } name)
                return name;
        }
        return null;
    }

    [GeneratedRegex(@"\n\s*- CarIdx:\s*")] private static partial Regex CarIdxSplit();
    [GeneratedRegex(@"^-?\d+")] private static partial Regex LeadingInt();
}
