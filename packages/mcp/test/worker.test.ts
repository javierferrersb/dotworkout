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
});
