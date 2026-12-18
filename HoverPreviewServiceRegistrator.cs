using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.HoverPreview;

public sealed class HoverPreviewServiceRegistrator : IPluginServiceRegistrator
{
    public void RegisterServices(IServiceCollection services, IServerApplicationHost applicationHost)
    {
        services.AddTransient<IStartupFilter, HoverPreviewStartupFilter>();
        services.AddSingleton<TrailerRuleStore>();
        services.AddSingleton<TrailerVerifier>();
    }
}
