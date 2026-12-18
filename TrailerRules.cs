using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using MediaBrowser.Common.Configuration;

namespace Jellyfin.Plugin.HoverPreview;

/// <summary>Independent of visual settings; importing the interface never changes trailer rules.</summary>
public sealed class TrailerRules
{
    public string[] LanguageOrder { get; set; } = ["fr", "original", "en", "other"];
    public Dictionary<Guid, ManualTrailer> Manual { get; set; } = new();
    public Dictionary<Guid, HashSet<string>> Blocked { get; set; } = new();
    public Dictionary<Guid, Dictionary<string, string>> Languages { get; set; } = new();
    public HashSet<string> GlobalBlocked { get; set; } = new(StringComparer.Ordinal);
}
public sealed record ManualTrailer(string Url, string Language);
public sealed record TrailerLink(string Key, string Url, string Provider);

public sealed class TrailerRuleStore
{
    private readonly string _path;
    private readonly object _gate = new();
    private TrailerRules? _current;

    public TrailerRuleStore(IApplicationPaths paths)
    {
        _path = Path.Combine(paths.PluginConfigurationsPath, "HoverPreview.trailers.json");
    }

    // Callers must never modify the published snapshot. Updates clone then persist before publishing.
    public TrailerRules Read()
    {
        lock (_gate)
        {
            return _current ??= File.Exists(_path)
                ? JsonSerializer.Deserialize<TrailerRules>(File.ReadAllText(_path)) ?? throw new InvalidDataException("Invalid trailer rules.")
                : new TrailerRules();
        }
    }

    public void Update(Action<TrailerRules> edit)
    {
        lock (_gate)
        {
            var copy = JsonSerializer.Deserialize<TrailerRules>(JsonSerializer.Serialize(Read()))!;
            edit(copy);
            Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
            var temp = _path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                File.WriteAllText(temp, JsonSerializer.Serialize(copy, new JsonSerializerOptions { WriteIndented = true }));
                File.Move(temp, _path, true);
                _current = copy;
            }
            finally
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
        }
    }
}

public static partial class TrailerUrls
{
    private static readonly string[] Languages = ["fr", "original", "en", "other"];
    public static bool IsLanguage(string? language) => Languages.Contains(language);
    public static bool ValidOrder(string[]? order) =>
        order is { Length: 4 } && order.Distinct().Count() == 4 && order.All(IsLanguage);

    [GeneratedRegex(@"^[A-Za-z0-9_-]{11}$", RegexOptions.CultureInvariant)]
    private static partial Regex YoutubeId();
    [GeneratedRegex(@"^[A-Za-z0-9]{1,32}$", RegexOptions.CultureInvariant)]
    private static partial Regex DailymotionId();
    [GeneratedRegex(@"^[0-9]{1,20}$", RegexOptions.CultureInvariant)]
    private static partial Regex VimeoId();

    // Parse provider identifiers, never trust the input as an embed URL. Direct videos are sent
    // only to a browser (never fetched by the server), without credentials or a Jellyfin token.
    public static TrailerLink? Parse(string? input)
    {
        if (input is null || input.Length > 2048 || !Uri.TryCreate(input.Trim(), UriKind.Absolute, out var u)
            || u.Scheme != Uri.UriSchemeHttps || !u.IsDefaultPort || u.UserInfo.Length != 0
            || u.HostNameType != UriHostNameType.Dns || u.Fragment.Length != 0)
            return null;

        var host = u.IdnHost.ToLowerInvariant();
        var segments = u.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
        string? id = null;
        if (host is "youtu.be" or "youtube.com" or "www.youtube.com" or "m.youtube.com" or "www.youtube-nocookie.com" or "youtube-nocookie.com")
        {
            if (host == "youtu.be" && segments.Length == 1) id = segments[0];
            else if (segments.Length == 1 && segments[0] == "watch")
            {
                foreach (var part in u.Query.TrimStart('?').Split('&'))
                    if (part.StartsWith("v=", StringComparison.Ordinal)) { id = part[2..]; break; }
            }
            else if (segments.Length == 2 && segments[0] is "embed" or "shorts" or "live") id = segments[1];
            return id is not null && YoutubeId().IsMatch(id)
                ? new("youtube:" + id, "https://www.youtube.com/watch?v=" + id, "youtube") : null;
        }
        if (host is "dailymotion.com" or "www.dailymotion.com" or "dai.ly")
        {
            if (host == "dai.ly" && segments.Length == 1) id = segments[0];
            else if (segments.Length == 2 && segments[0] == "video") id = segments[1].Split('_')[0];
            else if (segments.Length == 3 && segments[0] == "embed" && segments[1] == "video") id = segments[2];
            return id is not null && DailymotionId().IsMatch(id)
                ? new("dailymotion:" + id, "https://www.dailymotion.com/video/" + id, "dailymotion") : null;
        }
        if (host is "vimeo.com" or "www.vimeo.com" or "player.vimeo.com")
        {
            if (segments.Length == 1) id = segments[0];
            else if (segments.Length == 2 && segments[0] == "video") id = segments[1];
            // Unlisted/private Vimeo links are not normalized by dropping their privacy hash.
            return id is not null && u.Query.Length == 0 && VimeoId().IsMatch(id)
                ? new("vimeo:" + id, "https://vimeo.com/" + id, "vimeo") : null;
        }
        if (!host.Contains('.') || host.EndsWith('.') || host is "localhost" or "localhost.localdomain"
            || new[] { ".local", ".localhost", ".internal", ".lan", ".home", ".test", ".invalid", ".example", ".onion" }.Any(s => host.EndsWith(s, StringComparison.Ordinal))
            || IPAddress.TryParse(host, out _))
            return null;
        if (u.AbsolutePath.EndsWith(".mp4", StringComparison.OrdinalIgnoreCase) || u.AbsolutePath.EndsWith(".webm", StringComparison.OrdinalIgnoreCase))
            return new("direct:" + u.AbsoluteUri, u.AbsoluteUri, "direct");
        return null;
    }
}
