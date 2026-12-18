# Hover Preview 1.1.0

Standalone Jellyfin Web hover previews for movies, series and episodes. Maintainer: floxiby.

## Requirements and installation

- Jellyfin 12.4 (target ABI 12.4.0.0)
- .NET 10 SDK to build from source

Run `dotnet restore` and `dotnet build -c Release`. Stop Jellyfin, remove the previous plugin version from the active plugins directory (keep a backup), and install the built DLL and meta.json in `plugins/HoverPreview_1.1.0.0`. Restart Jellyfin and refresh the browser (Ctrl+F5).

## Configuration

Dashboard > Plugins > Hover Preview. Settings are global. Save changes and refresh Jellyfin Web. The Interface tab retains the five previous sections. The Trailer management tab offers an administrator-triggered audit and independent trailer rules. Default delays: opening 550 ms, trailer 50 ms, closing 250 ms, animation 150 ms. Playback priority is local, manually supplied URL, then Jellyfin remote references; YouTube is optional. The admin preview is illustrative. Touch pointers do not trigger previews.

## Trailer management

- Manually scan films and series across all libraries. Episodes are excluded from the audit, not from hover.
- Filter by library, type, status and title. The default view shows anomalies and unknown results; switch to all media to correct an existing trailer.
- One manual HTTPS URL per item: YouTube, Dailymotion, public Vimeo, direct MP4 or WebM. Set the language of manual, local or native references; reorder the language preference within each source priority.
- Block a reference for an item or globally. Equivalent provider URLs are normalized. Remove blocks in the item or global list.
- Rules are stored independently at `plugins/configurations/HoverPreview.trailers.json` (relative to Jellyfin's data directory), not in the interface export. Native Jellyfin metadata is not overwritten. Back up this file alongside the existing plugin configuration.
- Refresh Jellyfin Web after modifying rules. Scan results are kept in the currently open administration page; a new scan is manual. No trailer discovery, user reporting or dedicated inter-plugin API is provided.

The keyless YouTube check uses a fixed oEmbed endpoint, no redirects and limited concurrency. It cannot reliably distinguish deleted, private, embedded-disabled or region-restricted videos, and an oEmbed response cannot guarantee playback. Unknown results are not called invalid. Local checks test the file path already indexed by Jellyfin, not arbitrary supplied URLs; a missing file and an inaccessible disk cannot be distinguished. Direct URLs and other providers have unknown availability until browser playback. Known limitation in 1.1.0: Dailymotion now requires a Player ID and its legacy embeds can return HTTP 403. The original Dailymotion link remains available. Private Vimeo links are not supported. External embeds and direct media may be blocked by browser policy or CSP; no CSP is weakened.

## Source layout

- `HoverPreviewPlugin.cs`: plugin identity and configuration page registration.
- `HoverPreviewConfiguration.cs`: persisted configuration schema.
- `HoverPreviewServiceRegistrator.cs`: middleware registration.
- `HoverPreviewStartupFilter.cs`: embedded script delivery and web page injection.
- `hover-preview.js`: authenticated metadata requests, session-scoped caches, rendering and player lifecycle.
- `config.html`: native administration page, trailer audit and existing interface JSON import/export.
- `TrailerController.cs`: authenticated playback and elevated administration routes.
- `TrailerRules.cs`: atomic local rule store, normalized URL and language validation.
- `TrailerVerifier.cs`: bounded, fixed-host YouTube checking.
- `tests/`: dependency-free .NET assertions, Node URL tests and optional browser mock.
- `meta.json`: plugin metadata.

## Security and limitations

Caches are bounded and session-scoped. YouTube URLs and player messages are validated. No manual token URL fallback is used; native Jellyfin download URLs may contain a token. Native API requests may continue after cancellation. Existing CSP is not weakened. YouTube and browser warnings can remain. Atmos is shown only when explicitly identified in stream metadata. No security certification is implied.

## Changelog

- 1.1.0: manual trailer audit, portable rule storage, supported remote providers and blocking/corrections.

- 0.5.0: source cleanup, formatting, removal of unused helper and styles, documentation consolidation.
- 0.4.0: session-scoped caches, request coalescing, trailer URL validation and player cleanup.
- 0.3.3: simplified administration, animation preview, validated JSON import/export, removal of obsolete settings.
- 0.2.1: native configuration, metadata and trailer UI improvements.
- 0.1.4: initial working hover and trailer playback.

## Validation

Compiled against Jellyfin 12.4.0 with the .NET 10 SDK. Run `dotnet run --project tests/HoverPreview.Tests.csproj -c Release` and `node tests/player.test.cjs` for the repeatable checks. A Playwright mock is included but requires an installed browser; it has not been executed successfully in the build environment. Manual YouTube playback was validated locally by the maintainer; Dailymotion has the known limitation above. Licensed GPL-3.0-only. 

## Catalog installation

Add `https://raw.githubusercontent.com/floxiby/Hover-Preview---Jellyfin/main/manifest.json` in Dashboard > Plugins > Repositories. Install Hover Preview from the catalog and restart Jellyfin. No JavaScript Injector required.

## Release workflow

Ordinary pushes to main build the plugin and upload the artifact. Publication is explicit: run the workflow with the publish input enabled, or include `[publish-release]` in a validated release commit. The workflow retains earlier catalog versions and refuses to overwrite an existing release.

## Credits and license

Maintainer: floxiby. Inspired by [ParticularFlix-JMSFusion](https://github.com/hebolysouza/ParticularFlix-JMSFusion). GPL-3.0-only; see LICENSE. [French documentation](README.fr.md).
