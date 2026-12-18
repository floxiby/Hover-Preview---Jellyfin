using System.Reflection;
using Jellyfin.Plugin.HoverPreview;
using MediaBrowser.Common.Configuration;
using Microsoft.AspNetCore.Authorization;

int checks = 0;
void Check(bool condition, string name)
{
    if (!condition) throw new Exception("FAIL: " + name);
    Console.WriteLine("OK " + name);
    checks++;
}

var youtube = TrailerUrls.Parse("https://www.youtube.com/watch?v=gRZe0nyex-U");
Check(youtube?.Key == "youtube:gRZe0nyex-U", "YouTube canonical");
Check(TrailerUrls.Parse("https://youtu.be/gRZe0nyex-U?si=abcdef")?.Key == youtube?.Key, "Short URL bypass blocked");
Check(TrailerUrls.Parse("https://www.youtube-nocookie.com/embed/gRZe0nyex-U")?.Key == youtube?.Key, "Embed URL same key");
Check(TrailerUrls.Parse("https://youtube.com/shorts/gRZe0nyex-U")?.Key == youtube?.Key, "Shorts URL same key");
Check(TrailerUrls.Parse("https://www.dailymotion.com/video/x123")?.Key == "dailymotion:x123", "Dailymotion");
Check(TrailerUrls.Parse("https://dai.ly/x123")?.Key == "dailymotion:x123", "Dailymotion short link");
Check(TrailerUrls.Parse("https://player.vimeo.com/video/123456")?.Key == "vimeo:123456", "Vimeo");
Check(TrailerUrls.Parse("https://video.example.com/trailer.webm?signature=abc")?.Provider == "direct", "Direct WebM");
foreach (var value in new[] {
    "http://youtu.be/gRZe0nyex-U", "https://youtube.com.evil.com/watch?v=gRZe0nyex-U",
    "https://youtube.com@evil.com/watch?v=gRZe0nyex-U", "https://127.0.0.1/trailer.mp4",
    "https://[::1]/trailer.mp4", "https://localhost/trailer.mp4", "https://foo.local/trailer.mp4",
    "https://user:pass@video.example.com/trailer.mp4", "https://video.example.com:8443/trailer.mp4",
    "https://example.com/script.js", "javascript:alert(1)", "https://youtu.be/short",
    "https://vimeo.com/123456/privatehash" })
    Check(TrailerUrls.Parse(value) is null, "Reject " + value);
Check(TrailerUrls.ValidOrder(["original", "en", "fr", "other"]), "Language order");
Check(!TrailerUrls.ValidOrder(["fr", "fr", "en", "other"]), "Duplicate language rejected");
Check(!TrailerUrls.ValidOrder(["fr", "en", "other", "xx"]), "Unknown language rejected");

var dir = Path.Combine(Path.GetTempPath(), "hp-tests-" + Guid.NewGuid().ToString("N"));
try
{
    var paths = DispatchProxy.Create<IApplicationPaths, TestPaths>();
    ((TestPaths)(object)paths).DirectoryPath = dir;
    var store = new TrailerRuleStore(paths);
    var id = Guid.NewGuid();
    Check(store.Read().Manual.Count == 0, "Empty rules default");
    store.Update(r => {
        r.Manual[id] = new(youtube!.Url, "fr");
        r.Blocked[id] = new() { youtube.Key };
        r.GlobalBlocked.Add("vimeo:123456");
        r.Languages[id] = new() { [youtube.Key] = "original" };
        r.LanguageOrder = ["en", "fr", "original", "other"];
    });
    var restored = new TrailerRuleStore(paths).Read();
    Check(restored.Manual[id].Url == youtube!.Url, "Manual URL persisted");
    Check(restored.Blocked[id].Contains(youtube.Key), "Per-item block persisted");
    Check(restored.GlobalBlocked.Contains("vimeo:123456"), "Global block persisted");
    Check(restored.LanguageOrder[0] == "en", "Language order persisted");
    Check(restored.Languages[id][youtube.Key] == "original", "Candidate language persisted");
    try { store.Update(r => { r.Manual.Clear(); throw new InvalidOperationException(); }); }
    catch (InvalidOperationException) { }
    Check(store.Read().Manual.ContainsKey(id), "Failed update does not alter snapshot");
    Check(new TrailerRuleStore(paths).Read().Manual.ContainsKey(id), "Failed update does not overwrite disk");
    store.Update(r => r.Manual.Remove(id));
    Check(!new TrailerRuleStore(paths).Read().Manual.ContainsKey(id), "Manual URL removed");
}
finally { if (Directory.Exists(dir)) Directory.Delete(dir, true); }

Check(typeof(TrailerController).GetCustomAttribute<AuthorizeAttribute>() is not null, "Playback requires authentication");
foreach (var name in new[] { "Settings", "SaveSettings", "SaveManual", "Block", "SetLanguage", "UnblockGlobal", "AuditItem", "Scan" })
    Check(typeof(TrailerController).GetMethod(name)!.GetCustomAttributes<AuthorizeAttribute>().Any(x => x.Policy == "RequiresElevation"),
        name + " requires elevation");
Check(await new TrailerVerifier().Check("direct:https://evil.example.com/a.mp4", CancellationToken.None) == "unknown", "Verifier refuses arbitrary URLs without network");

Console.WriteLine($"{checks} checks passed.");

public class TestPaths : DispatchProxy
{
    public string DirectoryPath { get; set; } = "";
    protected override object? Invoke(MethodInfo? method, object?[]? args) =>
        method?.Name == "get_PluginConfigurationsPath" ? DirectoryPath : throw new NotSupportedException(method?.Name);
}
