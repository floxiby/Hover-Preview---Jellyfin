using System;
using System.Collections.Generic;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Model.Serialization;

namespace Jellyfin.Plugin.HoverPreview;

public sealed class HoverPreviewPlugin : BasePlugin<HoverPreviewConfiguration>, IHasWebPages
{
    public HoverPreviewPlugin(IApplicationPaths applicationPaths, IXmlSerializer xmlSerializer)
        : base(applicationPaths, xmlSerializer)
    {
        Instance = this;
    }

    public static HoverPreviewPlugin? Instance { get; private set; }
    public IEnumerable<PluginPageInfo> GetPages() => new[] { new PluginPageInfo { Name = "HoverPreviewConfig", EmbeddedResourcePath = "Jellyfin.Plugin.HoverPreview.config.html" } };

    public override string Name => "Hover Preview";
    public override Guid Id => Guid.Parse("aa2e0913-bf31-4d60-9301-7f38fe684cad");
    public override string Description => "Standalone hover cards for movies, series and episodes in Jellyfin Web, with trailer management.";
}
