using System.Collections.Concurrent;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Jellyfin.Plugin.HoverPreview;

/// <summary>Keyless, conservative YouTube oEmbed check. Never performs a request to an arbitrary URL.</summary>
public sealed class TrailerVerifier
{
    private static readonly HttpClient Client = new(new HttpClientHandler
    {
        AllowAutoRedirect = false,
        UseCookies = false,
        UseDefaultCredentials = false
    }) { Timeout = TimeSpan.FromSeconds(4) };
    private readonly SemaphoreSlim _slots = new(4, 4);
    private readonly ConcurrentDictionary<string, (string Status, DateTime Until)> _cache = new();

    public string? KnownStatus(string key) =>
        _cache.TryGetValue(key, out var hit) && hit.Until > DateTime.UtcNow ? hit.Status : null;

    public async Task<string> Check(string key, CancellationToken cancellationToken)
    {
        if (!Regex.IsMatch(key, @"^youtube:[A-Za-z0-9_-]{11}$", RegexOptions.CultureInvariant)) return "unknown";
        if (_cache.TryGetValue(key, out var hit) && hit.Until > DateTime.UtcNow) return hit.Status;
        await _slots.WaitAsync(cancellationToken);
        try
        {
            if (_cache.TryGetValue(key, out hit) && hit.Until > DateTime.UtcNow) return hit.Status;
            var id = key["youtube:".Length..];
            var url = "https://www.youtube.com/oembed?format=json&url=" +
                Uri.EscapeDataString("https://www.youtube.com/watch?v=" + id);
            string status;
            try
            {
                using var response = await Client.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
                // These codes do not distinguish private, removed or embedding-disabled.
                status = response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Unauthorized or HttpStatusCode.Gone
                    ? "youtubeUnavailable" : "unknown";
                if (response.IsSuccessStatusCode)
                {
                    using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                    timeout.CancelAfter(TimeSpan.FromSeconds(4));
                    await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
                    var bytes = new byte[32768];
                    var length = 0;
                    while (length < bytes.Length)
                    {
                        var n = await stream.ReadAsync(bytes.AsMemory(length), timeout.Token);
                        if (n == 0) break;
                        length += n;
                    }
                    if (length < bytes.Length)
                    {
                        using var json = JsonDocument.Parse(bytes.AsMemory(0, length));
                        if (json.RootElement.TryGetProperty("type", out var type) && type.GetString() == "video")
                            status = "available";
                    }
                }
            }
            catch (Exception ex) when (ex is HttpRequestException or JsonException or IOException or InvalidOperationException ||
                ex is OperationCanceledException && !cancellationToken.IsCancellationRequested)
            { status = "unknown"; }

            if (_cache.Count >= 4000) _cache.Clear();
            _cache[key] = (status, DateTime.UtcNow.AddMinutes(status == "unknown" ? 2 : 10));
            return status;
        }
        finally { _slots.Release(); }
    }
}
