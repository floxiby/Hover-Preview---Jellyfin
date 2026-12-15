using MediaBrowser.Model.Plugins;
namespace Jellyfin.Plugin.HoverPreview;
public sealed class HoverPreviewConfiguration : BasePluginConfiguration
{
    public int DelayMs { get; set; } = 550;
    public int TrailerDelayMs { get; set; } = 50;
    public int CloseDelayMs { get; set; } = 250;
    public int AnimationMs { get; set; } = 150;
    public bool Movie { get; set; } = true;
    public bool Series { get; set; } = true;
    public bool Episode { get; set; } = true;
    public bool Date { get; set; } = true;
    public bool Runtime { get; set; } = true;
    public bool Rating { get; set; } = true;
    public bool OfficialRating { get; set; } = true;
    public bool Genres { get; set; } = true;
    public bool Quality { get; set; } = true;
    public bool Overview { get; set; } = true;
    public bool Logo { get; set; } = true;
    public bool YouTube { get; set; } = true;
    public bool DisableTouch { get; set; } = true;
    public string Background { get; set; } = "#141720";
    public string Accent { get; set; } = "#484f69";
    public string TextColor { get; set; } = "#ffffff";
    public string BorderColor { get; set; } = "#ffffff";
    public int BorderWidth { get; set; } = 1;
    public string Animation { get; set; } = "slide";
    public int OverviewLines { get; set; } = 5;
    public string DateFormat { get; set; } = "full";
    public string MetadataOrder { get; set; } = "technical,date,runtime,rating,classification,genres,overview";
    public string BadgeStyle { get; set; } = "filled";
    public bool ReturnToImage { get; set; } = true;
    public bool Resolution { get; set; } = true;
    public bool VideoCodec { get; set; } = true;
    public bool DynamicRange { get; set; } = true;
    public bool AudioCodec { get; set; } = true;
    public bool AudioTech { get; set; } = true;
    public bool AudioChannels { get; set; } = true;
}
