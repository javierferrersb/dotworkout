import type { McpHttpHandler } from "@modelcontextprotocol/server";
import { createHandler } from "./http.js";
import { ICONS } from "./icons.generated.js";

/**
 * Cloudflare Workers entry point.
 *
 * Everything the server needs is in the request, so there is no storage
 * binding, no database and no session. That is what keeps it inside a free
 * isolate: the expensive half of validation — protovalidate and its CEL engine
 * — never loads, because the HTTP tools check the compatibility matrix against
 * the request instead of against a finished message.
 */
interface Env {
  readonly DOTWORKOUT_SITE?: string;
  /**
   * The token ChatGPT's app review asks for at
   * /.well-known/openai-apps-challenge to prove this host belongs to us. Set
   * it as a Worker secret (it survives deploys, unlike a dashboard variable):
   * `npx wrangler secret put OPENAI_APPS_CHALLENGE` in packages/mcp.
   */
  readonly OPENAI_APPS_CHALLENGE?: string;
}

const DEFAULT_SITE = "https://workout.javierferrersb.dev";

let handler: McpHttpHandler | undefined;

/**
 * Open to any origin. The server is stateless, takes no credentials and keeps
 * nothing, so there is nothing a page could read through it that it could not
 * get by calling it directly, and browser-based MCP clients need the preflight.
 */
const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, GET, DELETE, OPTIONS",
  "access-control-allow-headers":
    "content-type, accept, authorization, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name, last-event-id",
  "access-control-expose-headers": "mcp-session-id, mcp-protocol-version",
  "access-control-max-age": "86400",
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * What a browser, a crawler or a connector directory sees here. A real page
 * rather than a note, because Google's favicon service (which Claude uses for
 * connector icons) only knows hosts it has indexed, and it does not index a
 * few lines of plain text.
 */
const HOME = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dot Workout MCP server: custom Apple Watch workouts for Claude and ChatGPT</title>
<meta name="description" content="A remote MCP server that lets Claude, ChatGPT and other AI assistants build custom Apple Watch workouts: intervals, repeats, and heart rate, pace, power and cadence targets. No account needed.">
<link rel="canonical" href="https://mcp.javierferrersb.dev/">
<link rel="icon" href="/favicon.ico" sizes="32x32 48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="color-scheme" content="dark light">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Dot Workout">
<meta property="og:url" content="https://mcp.javierferrersb.dev/">
<meta property="og:title" content="Dot Workout MCP server">
<meta property="og:description" content="Ask Claude or ChatGPT for a workout and add it to your Apple Watch. A remote MCP server, no account needed.">
<meta property="og:image" content="https://workout.javierferrersb.dev/og.png">
<meta property="og:image:width" content="2400">
<meta property="og:image:height" content="1260">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="https://workout.javierferrersb.dev/og.png">
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "WebApplication",
  "name": "Dot Workout MCP server",
  "url": "https://mcp.javierferrersb.dev/",
  "description": "A remote MCP server that lets Claude, ChatGPT and other AI assistants build custom Apple Watch workouts.",
  "applicationCategory": "HealthApplication",
  "operatingSystem": "Any",
  "isAccessibleForFree": true,
  "offers": { "@type": "Offer", "price": "0", "priceCurrency": "EUR" },
  "sameAs": ["https://github.com/javierferrersb/dotworkout", "https://claude.ai/directory/connectors/dotworkout", "https://chatgpt.com/plugins/plugin_asdk_app_6b0f44ceefa08191945d7630c06b2a52", "https://youtu.be/GenM_ACaK68"]
}
</script>
<style>
body{margin:0;font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,system-ui,sans-serif;background:#0d0d0e;color:#ededef}
main{max-width:680px;margin:0 auto;padding:40px 24px 64px}
h1{font-size:30px;line-height:1.2;margin:16px 0 8px}h2{font-size:20px;margin:32px 0 8px}
a{color:#5aa8ff}p,li{color:#c8c8cc}code{background:#1c1c1f;padding:2px 6px;border-radius:6px;font-size:15px}
pre{background:#1c1c1f;padding:12px 14px;border-radius:10px;overflow-x:auto}
@media (prefers-color-scheme:light){body{background:#fafaf9;color:#151514}p,li{color:#3d3d3a}a{color:#0a5fd0}code,pre{background:#efefec}}
</style>
</head>
<body>
<main>
<img src="/favicon.svg" alt="" width="48" height="48">
<h1>Dot Workout MCP server</h1>
<p>Build custom workouts for the Apple Watch from a description. Ask Claude or ChatGPT for “a Norwegian 4×4 in zone 4” or “8×50 freestyle on 1:00” and get a link that saves the workout to the Fitness app on your iPhone, which sends it to your Watch.</p>
<p>It covers the 14 activities the Workout app offers custom workouts for, with warm-ups, cool-downs, repeats, and heart rate, pace, power and cadence alerts, each checked against what the Watch accepts.</p>

<h2>Add it as a remote connector</h2>
<p>This address is an MCP endpoint, not a website. Add it to any MCP client as a remote connector. No account or sign-in is needed:</p>
<pre><code>https://mcp.javierferrersb.dev/mcp</code></pre>
<ul>
<li><strong>Claude:</strong> add <a href="https://claude.ai/directory/connectors/dotworkout">Dot Workout from the connector directory</a>.</li>
<li><strong>ChatGPT:</strong> install <a href="https://chatgpt.com/plugins/plugin_asdk_app_6b0f44ceefa08191945d7630c06b2a52">the Dot Workout plugin</a>.</li>
<li><strong>Claude Code:</strong> <code>claude mcp add --transport http -s user dotworkout https://mcp.javierferrersb.dev/mcp</code></li>
</ul>

<h2>More</h2>
<ul>
<li><a href="https://youtu.be/GenM_ACaK68">Watch the demo</a> (21 seconds)</li>
<li><a href="https://workout.javierferrersb.dev">Build a workout by hand in the browser</a></li>
<li><a href="https://github.com/javierferrersb/dotworkout">Source code and documentation on GitHub</a></li>
<li><a href="https://workout.javierferrersb.dev/privacy">Privacy policy</a> · <a href="https://workout.javierferrersb.dev/terms">Terms of use</a></li>
</ul>
</main>
</body>
</html>
`;

const ROBOTS = "User-agent: *\nAllow: /\n\nSitemap: https://mcp.javierferrersb.dev/sitemap.xml\n";

/** The one page a crawler should index here; /mcp is the endpoint, not a page. */
const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://mcp.javierferrersb.dev/</loc>
    <changefreq>monthly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`;

/** Icons change only with a deploy; a day keeps fetchers from asking on every visit. */
function icon(path: string): Response | undefined {
  const found = ICONS[path];
  if (found === undefined) return undefined;
  const bytes = Uint8Array.from(atob(found.base64), (c) => c.charCodeAt(0));
  return new Response(bytes, {
    headers: { "content-type": found.type, "cache-control": "public, max-age=86400" },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return new Response("ok", { headers: { "content-type": "text/plain" } });
    }

    if (url.pathname === "/.well-known/openai-apps-challenge") {
      const token = env.OPENAI_APPS_CHALLENGE?.trim();
      // The token alone, as plain text: no JSON, no trailing newline.
      return token
        ? new Response(token, { headers: { "content-type": "text/plain; charset=utf-8" } })
        : new Response("Not found.", { status: 404 });
    }

    if (url.pathname === "/sitemap.xml") {
      return new Response(SITEMAP, {
        headers: { "content-type": "application/xml; charset=utf-8" },
      });
    }

    if (url.pathname === "/robots.txt") {
      return new Response(ROBOTS, { headers: { "content-type": "text/plain; charset=utf-8" } });
    }

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(HOME, { headers: { "content-type": "text/html; charset=utf-8" } });
    }

    if (request.method === "GET" || request.method === "HEAD") {
      const found = icon(url.pathname);
      if (found !== undefined) return found;
    }

    if (url.pathname !== "/mcp") {
      return new Response("Not found. The MCP endpoint is /mcp.", { status: 404 });
    }

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    handler ??= createHandler({ site: env.DOTWORKOUT_SITE ?? DEFAULT_SITE });
    try {
      return withCors(await handler.fetch(request));
    } catch (error) {
      return withCors(
        new Response(JSON.stringify({ error: (error as Error).message }), {
          status: 500,
          headers: { "content-type": "application/json" },
        }),
      );
    }
  },
};
