using System.Net;
using System.Text.Json;
using Jellyfin.Data.Enums;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Entities;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.HoverPreview;

public sealed record TrailerCandidate(string Key, string Source, string Provider, string? Url, string? LocalId,
    string Name, string Language, string Status, string? BlockedBy);
public sealed record TrailerAuditRow(string Id, string Title, int? Year, string Type, string[] Libraries,
    TrailerCandidate[] Trailers, bool HasManual, string Status, string[] ItemBlocked);
public sealed record ManualRequest(string? Url, string? Language);
public sealed record BlockRequest(string? Key, string? Scope, bool Blocked);
public sealed record LanguageRequest(string[]? Order);
public sealed record CandidateLanguageRequest(string? Key, string? Language);

[ApiController]
[Authorize]
[Route("HoverPreview/Trailers")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class TrailerController : ControllerBase
{
    private readonly ILibraryManager _library;
    private readonly IUserManager _users;
    private readonly TrailerRuleStore _store;
    private readonly TrailerVerifier _verifier;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly SemaphoreSlim ScanGate = new(1, 1);

    public TrailerController(ILibraryManager library, IUserManager users, TrailerRuleStore store, TrailerVerifier verifier)
    {
        _library = library;
        _users = users;
        _store = store;
        _verifier = verifier;
    }

    // Use the authenticated principal, never a caller-supplied user id. API keys have no user id.
    private User? Caller() =>
        Guid.TryParse(User.FindFirst("Jellyfin-UserId")?.Value, out var id) && id != Guid.Empty
            ? _users.GetUserById(id) : null;

    private JsonResult JsonData(object value) => new(value, JsonOptions);
    private static bool Supported(BaseItem item) => item.GetBaseItemKind() is BaseItemKind.Movie or BaseItemKind.Series or BaseItemKind.Episode;
    private static bool Auditable(BaseItem item) => item.GetBaseItemKind() is BaseItemKind.Movie or BaseItemKind.Series;

    private static string? BlockedBy(TrailerRules rules, Guid item, string key) =>
        rules.GlobalBlocked.Contains(key) ? "global" :
        rules.Blocked.TryGetValue(item, out var set) && set.Contains(key) ? "item" : null;

    private static string Language(string? name)
    {
        // Jellyfin's MediaUrl lacks a language field. Only obvious labels count; unknown stays unknown.
        var text = " " + (name ?? "").ToLowerInvariant() + " ";
        if (System.Text.RegularExpressions.Regex.IsMatch(text, @"\b(vf|vff|vfq|français|française|french)\b")) return "fr";
        if (System.Text.RegularExpressions.Regex.IsMatch(text, @"\b(vo|original|vostfr)\b")) return "original";
        if (System.Text.RegularExpressions.Regex.IsMatch(text, @"\b(english|anglais)\b")) return "en";
        return "other";
    }

    private static int Rank(TrailerRules rules, string language)
    {
        var i = Array.IndexOf(rules.LanguageOrder, language);
        return i < 0 ? 99 : i;
    }

    private TrailerCandidate[] Candidates(BaseItem item, TrailerRules rules, User? user, bool audit)
    {
        var result = new List<TrailerCandidate>();
        foreach (var extra in item.GetExtras([ExtraType.Trailer], user))
        {
            var key = "local:" + extra.Id.ToString("N");
            // Only inspect paths Jellyfin already knows, not URLs supplied by a client.
            var exists = !string.IsNullOrEmpty(extra.Path) && Path.IsPathFullyQualified(extra.Path) && System.IO.File.Exists(extra.Path);
            result.Add(new(key, "local", "local", null, extra.Id.ToString("N"), extra.Name ?? "Local",
                Language(extra.Name), exists ? "available" : "localMissing", BlockedBy(rules, item.Id, key)));
        }

        if (rules.Manual.TryGetValue(item.Id, out var manual) && TrailerUrls.Parse(manual.Url) is { } parsed)
            result.Add(new(parsed.Key, "manual", parsed.Provider, parsed.Url, null, "URL manuelle", manual.Language,
                "unknown", BlockedBy(rules, item.Id, parsed.Key)));

        foreach (var entry in item.RemoteTrailers ?? [])
        {
            var parsedRemote = TrailerUrls.Parse(entry.Url);
            if (parsedRemote is null)
            {
                if (audit) result.Add(new("unsupported", "native", "unsupported", null, null, "Référence non prise en charge", "other", "unknown", null));
                continue;
            }
            result.Add(new(parsedRemote.Key, "native", parsedRemote.Provider, parsedRemote.Url, null, entry.Name ?? "Bande-annonce Jellyfin",
                Language(entry.Name), "unknown", BlockedBy(rules, item.Id, parsedRemote.Key)));
        }

        // Local > manual > Jellyfin remote. Language breaks ties within each source.
        return result.Select(x => x.Source != "manual" && rules.Languages.TryGetValue(item.Id, out var languages)
                && languages.TryGetValue(x.Key, out var value) && TrailerUrls.IsLanguage(value) ? x with { Language = value } : x)
            .OrderBy(x => x.Source == "local" ? 0 : x.Source == "manual" ? 1 : 2)
            .ThenBy(x => Rank(rules, x.Language)).DistinctBy(x => x.Key).ToArray();
    }

    [HttpGet("{id:guid}")]
    public IActionResult Playback(Guid id)
    {
        var user = Caller();
        if (user is null) return Unauthorized();
        var item = _library.GetItemById<BaseItem>(id, user);
        if (item is null || !Supported(item)) return NotFound();
        var candidates = Candidates(item, _store.Read(), user, false)
            .Where(x => x.BlockedBy is null && x.Status != "localMissing" && x.Provider != "unsupported" && _verifier.KnownStatus(x.Key) != "youtubeUnavailable")
            .Select(x => new { x.Provider, x.Url, x.LocalId });
        return JsonData(candidates);
    }

    [HttpGet("settings")]
    [Authorize(Policy = "RequiresElevation")]
    public IActionResult Settings()
    {
        var rules = _store.Read();
        return JsonData(new { rules.LanguageOrder, globalBlocked = rules.GlobalBlocked.Order().ToArray() });
    }

    [HttpPost("settings")]
    [RequestSizeLimit(16384)]
    [Authorize(Policy = "RequiresElevation")]
    public IActionResult SaveSettings([FromBody] LanguageRequest request)
    {
        if (!TrailerUrls.ValidOrder(request.Order)) return BadRequest();
        _store.Update(r => r.LanguageOrder = request.Order!);
        return JsonData(new { ok = true });
    }

    [HttpPost("{id:guid}/manual")]
    [RequestSizeLimit(16384)]
    [Authorize(Policy = "RequiresElevation")]
    public IActionResult SaveManual(Guid id, [FromBody] ManualRequest request)
    {
        var item = _library.GetItemById(id);
        if (item is null || !Auditable(item)) return NotFound();
        if (string.IsNullOrWhiteSpace(request.Url))
        {
            _store.Update(r => r.Manual.Remove(id));
            return JsonData(new { ok = true });
        }
        var link = TrailerUrls.Parse(request.Url);
        if (link is null || !TrailerUrls.IsLanguage(request.Language)) return BadRequest("Invalid trailer URL or language.");
        _store.Update(r => r.Manual[id] = new(link.Url, request.Language!));
        return JsonData(new { ok = true });
    }

    [HttpPost("{id:guid}/language")]
    [RequestSizeLimit(16384)]
    [Authorize(Policy = "RequiresElevation")]
    public IActionResult SetLanguage(Guid id, [FromBody] CandidateLanguageRequest request)
    {
        if (request.Key is null || request.Key.Length > 2070 || !TrailerUrls.IsLanguage(request.Language)) return BadRequest();
        var item = _library.GetItemById(id);
        if (item is null || !Auditable(item)) return NotFound();
        if (!Candidates(item, _store.Read(), null, true).Any(x => x.Key == request.Key && x.Source != "manual" && x.Provider != "unsupported"))
            return BadRequest("Unknown trailer.");
        _store.Update(r =>
        {
            if (!r.Languages.TryGetValue(id, out var languages)) r.Languages[id] = languages = new();
            languages[request.Key] = request.Language!;
        });
        return JsonData(new { ok = true });
    }

    [HttpPost("{id:guid}/block")]
    [RequestSizeLimit(16384)]
    [Authorize(Policy = "RequiresElevation")]
    public IActionResult Block(Guid id, [FromBody] BlockRequest request)
    {
        if (request.Key is null || request.Key.Length > 2070 || request.Scope is not ("item" or "global")) return BadRequest();
        var item = _library.GetItemById(id);
        if (item is null || !Auditable(item)) return NotFound();
        var rules = _store.Read();
        if (request.Blocked && !Candidates(item, rules, null, true).Any(x => x.Key == request.Key && x.Provider != "unsupported"))
            return BadRequest("Unknown trailer.");
        _store.Update(r =>
        {
            if (request.Scope == "global")
            {
                if (request.Blocked) r.GlobalBlocked.Add(request.Key);
                else r.GlobalBlocked.Remove(request.Key);
            }
            else
            {
                if (!r.Blocked.TryGetValue(id, out var set)) r.Blocked[id] = set = new();
                if (request.Blocked) set.Add(request.Key);
                else set.Remove(request.Key);
                if (set.Count == 0) r.Blocked.Remove(id);
            }
        });
        return JsonData(new { ok = true });
    }

    [HttpPost("unblock")]
    [RequestSizeLimit(16384)]
    [Authorize(Policy = "RequiresElevation")]
    public IActionResult UnblockGlobal([FromBody] BlockRequest request)
    {
        if (request.Key is null || request.Key.Length > 2070) return BadRequest();
        _store.Update(r => r.GlobalBlocked.Remove(request.Key));
        return JsonData(new { ok = true });
    }

    [HttpGet("{id:guid}/audit")]
    [Authorize(Policy = "RequiresElevation")]
    public async Task<IActionResult> AuditItem(Guid id, CancellationToken cancellationToken)
    {
        var item = _library.GetItemById(id);
        if (item is null || !Auditable(item)) return NotFound();
        return JsonData(await Audit(item, _store.Read(), cancellationToken));
    }

    [HttpGet("scan")]
    [Authorize(Policy = "RequiresElevation")]
    public async Task<IActionResult> Scan([FromQuery] int startIndex = 0, [FromQuery] int limit = 16, CancellationToken cancellationToken = default)
    {
        if (startIndex < 0 || limit is < 1 or > 20) return BadRequest();
        if (!await ScanGate.WaitAsync(0, cancellationToken)) return StatusCode(409, "Another scan batch is running.");
        try
        {
            var query = new InternalItemsQuery
            {
                IncludeItemTypes = [BaseItemKind.Movie, BaseItemKind.Series],
                Recursive = true,
                IsVirtualItem = false,
                StartIndex = startIndex,
                Limit = limit,
                OrderBy = [(ItemSortBy.SortName, SortOrder.Ascending)],
                EnableTotalRecordCount = true
            };
            var result = _library.GetItemsResult(query);
            var rules = _store.Read();
            var rows = await Task.WhenAll(result.Items.Select(item => Audit(item, rules, cancellationToken)));
            return JsonData(new { items = rows, total = result.TotalRecordCount });
        }
        finally { ScanGate.Release(); }
    }

    private async Task<TrailerAuditRow> Audit(BaseItem item, TrailerRules rules, CancellationToken ct)
    {
        var candidates = Candidates(item, rules, null, true);
        var verified = await Task.WhenAll(candidates.Select(async c => c.Provider == "youtube" && c.BlockedBy is null
            ? c with { Status = await _verifier.Check(c.Key, ct) } : c));
        var usable = verified.Where(c => c.BlockedBy is null).ToArray();
        // Keep individual anomalies visible even if a different alternative is available.
        var status = verified.Length == 0 ? "missing" :
            usable.Length == 0 ? "blocked" :
            usable.Any(c => c.Status == "available") ? "available" :
            usable.Any(c => c.Status == "unknown") ? "unknown" :
            usable.Any(c => c.Status == "localMissing") ? "localMissing" : "youtubeUnavailable";
        return new(item.Id.ToString("N"), item.Name ?? "", item.ProductionYear, item.GetBaseItemKind().ToString(),
            _library.GetCollectionFolders(item).Select(f => f.Name ?? "").Distinct().ToArray(), verified,
            rules.Manual.ContainsKey(item.Id), status, rules.Blocked.TryGetValue(item.Id, out var itemBlocked) ? itemBlocked.Order().ToArray() : []);
    }
}
