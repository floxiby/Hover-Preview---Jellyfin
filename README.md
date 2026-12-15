# Hover Preview 1.0.0

Standalone Jellyfin Web hover previews for movies, series and episodes. Maintainer: floxiby.

## Requirements and installation

- Jellyfin 12.4 (target ABI 12.4.0.0)
- .NET 10 SDK to build from source

Run `dotnet restore` and `dotnet build -c Release`. Stop Jellyfin, remove the previous plugin version from the active plugins directory (keep a backup), and install the built DLL and meta.json in `plugins/HoverPreview_1.0.0.0`. Restart Jellyfin and refresh the browser (Ctrl+F5).

## Configuration

Dashboard > Plugins > Hover Preview. Settings are global. Save changes and refresh Jellyfin Web. The five tabs cover general behavior, appearance, content, trailers and advanced import/export. Default delays: opening 550 ms, trailer 50 ms, closing 250 ms, animation 150 ms. Local trailers take priority; YouTube is optional. The admin preview is illustrative. Touch pointers do not trigger previews.

## Source layout

- `HoverPreviewPlugin.cs`: plugin identity and configuration page registration.
- `HoverPreviewConfiguration.cs`: persisted configuration schema.
- `HoverPreviewServiceRegistrator.cs`: middleware registration.
- `HoverPreviewStartupFilter.cs`: embedded script delivery and web page injection.
- `hover-preview.js`: authenticated metadata requests, session-scoped caches, rendering and player lifecycle.
- `config.html`: native administration page, validation and JSON import/export.
- `meta.json`: plugin metadata.

## Security and limitations

Caches are bounded and session-scoped. YouTube URLs and player messages are validated. No manual token URL fallback is used; native Jellyfin download URLs may contain a token. Native API requests may continue after cancellation. Existing CSP is not weakened. YouTube and browser warnings can remain. Atmos is shown only when explicitly identified in stream metadata. No security certification is implied.

## Changelog

- 0.5.0: source cleanup, formatting, removal of unused helper and styles, documentation consolidation.
- 0.4.0: session-scoped caches, request coalescing, trailer URL validation and player cleanup.
- 0.3.3: simplified administration, animation preview, validated JSON import/export, removal of obsolete settings.
- 0.2.1: native configuration, metadata and trailer UI improvements.
- 0.1.4: initial working hover and trailer playback.

## Validation

JavaScript syntax checked. C# compilation and Jellyfin integration must be tested locally before publication. Licensed GPL-3.0-only. Release pending build validation.

## Catalog installation (after public release)

Add `https://raw.githubusercontent.com/floxiby/Hover-Preview---Jellyfin/main/manifest.json` in Dashboard > Plugins > Repositories. Install Hover Preview from the catalog and restart Jellyfin. No JavaScript Injector required.

## Credits and license

Maintainer: floxiby. Inspired by [ParticularFlix-JMSFusion](https://github.com/hebolysouza/ParticularFlix-JMSFusion). GPL-3.0-only; see LICENSE. [French documentation](README.fr.md).
