using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.HoverPreview;

public sealed class HoverPreviewStartupFilter : IStartupFilter
{
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next)
    {
        return app =>
        {
            app.UseMiddleware<HoverPreviewMiddleware>();
            next(app);
        };
    }
}

public sealed class HoverPreviewMiddleware
{
    private const string AssetPath = "/HoverPreview/assets/hover-preview.js";
    private const string Injection = "<!-- HoverPreview -->\n<script defer src=\"../HoverPreview/assets/hover-preview.js?v=1.1.0.0\"></script>";
    private readonly RequestDelegate _next;
    private readonly ILogger<HoverPreviewMiddleware> _logger;
    private static readonly Lazy<string> Script = new(LoadScript);

    public HoverPreviewMiddleware(RequestDelegate next, ILogger<HoverPreviewMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    private static string LoadScript()
    {
        using var resource = typeof(HoverPreviewPlugin).Assembly
            .GetManifestResourceStream("Jellyfin.Plugin.HoverPreview.hover-preview.js")
            ?? throw new InvalidOperationException("Embedded hover-preview.js is missing.");
        using var reader = new StreamReader(resource, Encoding.UTF8);
        return reader.ReadToEnd();
    }

    public async Task InvokeAsync(HttpContext context)
    {
        if (context.Request.Path.Equals(AssetPath, StringComparison.OrdinalIgnoreCase))
        {
            if (!HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method))
            {
                context.Response.StatusCode = 405;
                context.Response.Headers["Allow"] = "GET, HEAD";
                return;
            }
            context.Response.Headers["X-Content-Type-Options"] = "nosniff";
            context.Response.ContentType = "application/javascript; charset=utf-8";
            context.Response.Headers.CacheControl = "no-store";
            if (HttpMethods.IsHead(context.Request.Method)) return;
            var config = HoverPreviewPlugin.Instance?.Configuration ?? new HoverPreviewConfiguration();
            var json = System.Text.Json.JsonSerializer.Serialize(config);
            await context.Response.WriteAsync("window.__hoverPreviewConfig = " + json + ";\n" + Script.Value, context.RequestAborted);
            return;
        }

        var path = context.Request.Path.Value ?? "";
        if (!path.Equals("/web/index.html", StringComparison.OrdinalIgnoreCase)
            && !path.Equals("/web/", StringComparison.OrdinalIgnoreCase)
            && !path.Equals("/web", StringComparison.OrdinalIgnoreCase))
        {
            await _next(context);
            return;
        }

        var originalBody = context.Response.Body;
        await using var buffer = new MemoryStream();
        context.Response.Body = buffer;
        try
        {
            await _next(context);
            buffer.Position = 0;
            var contentType = context.Response.ContentType ?? "";
            if (context.Response.StatusCode != 200
                || !contentType.Contains("text/html", StringComparison.OrdinalIgnoreCase)
                || context.Response.Headers.ContainsKey("Content-Encoding"))
            {
                context.Response.Body = originalBody;
                context.Response.ContentLength = buffer.Length;
                await buffer.CopyToAsync(originalBody, context.RequestAborted);
                return;
            }

            using var reader = new StreamReader(buffer, Encoding.UTF8, detectEncodingFromByteOrderMarks: true, leaveOpen: true);
            var html = await reader.ReadToEndAsync(context.RequestAborted);
            if (!html.Contains("<!-- HoverPreview -->", StringComparison.Ordinal))
            {
                var index = html.IndexOf("</head>", StringComparison.OrdinalIgnoreCase);
                html = index >= 0 ? html.Insert(index, Injection + "\n") : html + Injection;
            }
            var bytes = Encoding.UTF8.GetBytes(html);
            context.Response.Body = originalBody;
            context.Response.ContentLength = bytes.Length;
            await originalBody.WriteAsync(bytes, context.RequestAborted);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Hover Preview middleware failed");
            context.Response.Body = originalBody;
            throw;
        }
        finally
        {
            context.Response.Body = originalBody;
        }
    }
}
