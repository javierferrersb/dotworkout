import assert from "node:assert/strict";
import { describe, it } from "node:test";
import worker from "../src/worker.js";

const env = {};

describe("the Worker", () => {
  it("answers a browser's preflight, and marks replies readable from any origin", async () => {
    const preflight = await worker.fetch(
      new Request("https://mcp.example/mcp", {
        method: "OPTIONS",
        headers: { origin: "https://app.example", "access-control-request-method": "POST" },
      }),
      env,
    );
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
    assert.match(
      preflight.headers.get("access-control-allow-headers") ?? "",
      /mcp-protocol-version/,
    );

    const reply = await worker.fetch(
      new Request("https://mcp.example/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-11-25",
            capabilities: {},
            clientInfo: { name: "t", version: "1" },
          },
        }),
      }),
      env,
    );
    assert.equal(reply.status, 200);
    assert.equal(reply.headers.get("access-control-allow-origin"), "*");
  });

  it("tells someone who opens it in a browser what it is", async () => {
    const home = await worker.fetch(new Request("https://mcp.example/"), env);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /remote connector/);
  });

  it("names its icons on the home page, for directories and favicon services", async () => {
    const page = await (await worker.fetch(new Request("https://mcp.example/"), env)).text();
    assert.match(page, /<link rel="icon" href="\/favicon.ico"/);
    assert.match(page, /<link rel="apple-touch-icon" href="\/apple-touch-icon.png">/);
  });

  it("gives crawlers a page with a title, a description and the connector address", async () => {
    const page = await (await worker.fetch(new Request("https://mcp.example/"), env)).text();
    assert.match(page, /<title>[^<]+Apple Watch[^<]+<\/title>/);
    assert.match(page, /<meta name="description" content="[^"]{60,}">/);
    assert.match(page, /https:\/\/mcp\.javierferrersb\.dev\/mcp/);
  });

  it("lets crawlers in through robots.txt", async () => {
    const robots = await worker.fetch(new Request("https://mcp.example/robots.txt"), env);
    assert.equal(robots.status, 200);
    const text = await robots.text();
    assert.match(text, /Allow: \//);
    assert.match(text, /Sitemap: https:\/\/mcp\.javierferrersb\.dev\/sitemap\.xml/);
  });

  it("lists its home page in sitemap.xml", async () => {
    const sitemap = await worker.fetch(new Request("https://mcp.example/sitemap.xml"), env);
    assert.equal(sitemap.status, 200);
    assert.match(sitemap.headers.get("content-type") ?? "", /xml/);
    assert.match(await sitemap.text(), /<loc>https:\/\/mcp\.javierferrersb\.dev\/<\/loc>/);
  });

  it("describes itself to link previews and search engines", async () => {
    const page = await (await worker.fetch(new Request("https://mcp.example/"), env)).text();
    assert.match(page, /<meta property="og:image" content="https:\/\/[^"]+og\.png">/);
    const ld = page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ld, "has structured data");
    assert.equal(JSON.parse(ld[1] ?? "{}")["@type"], "WebApplication");
  });

  it("answers ChatGPT's domain challenge with the bare token, once one is set", async () => {
    const path = "https://mcp.example/.well-known/openai-apps-challenge";
    assert.equal((await worker.fetch(new Request(path), env)).status, 404);

    const reply = await worker.fetch(new Request(path), { OPENAI_APPS_CHALLENGE: " tok_123\n" });
    assert.equal(reply.status, 200);
    assert.equal(reply.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.equal(await reply.text(), "tok_123");
  });

  it("serves its favicons with the right types and bytes", async () => {
    const ico = await worker.fetch(new Request("https://mcp.example/favicon.ico"), env);
    assert.equal(ico.status, 200);
    assert.equal(ico.headers.get("content-type"), "image/x-icon");
    const bytes = new Uint8Array(await ico.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 4)], [0, 0, 1, 0], "an ICO header");

    const png = await worker.fetch(new Request("https://mcp.example/apple-touch-icon.png"), env);
    assert.equal(png.headers.get("content-type"), "image/png");
    const sig = new Uint8Array(await png.arrayBuffer()).subarray(0, 4);
    assert.deepEqual([...sig], [0x89, 0x50, 0x4e, 0x47], "a PNG signature");

    const svg = await worker.fetch(new Request("https://mcp.example/favicon.svg"), env);
    assert.equal(svg.headers.get("content-type"), "image/svg+xml");
    assert.match(await svg.text(), /^<svg /);
  });
});
