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

const HOME_TEXT = `dotworkout MCP server

Builds custom Apple Watch workouts. This is an MCP endpoint, not a web page:
add https://mcp.javierferrersb.dev/mcp to Claude, ChatGPT or any MCP client as
a remote connector. No account needed.

More: https://github.com/javierferrersb/dotworkout/tree/main/packages/mcp
`;

/**
 * The same note as a page, so that it can name its icons: connector
 * directories and favicon services read this host's page and /favicon.ico,
 * not the icons in serverInfo.
 */
const HOME = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>dotworkout MCP server</title>
<link rel="icon" href="/favicon.ico" sizes="32x32 48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
</head>
<body><pre>${HOME_TEXT}</pre></body>
</html>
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
