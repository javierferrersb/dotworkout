import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decode } from "@dotworkout/codec";
import { readWorkoutLink, steps } from "@dotworkout/domain";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createHandler, handle } from "../src/http.js";
import { buildServer, type LocalAccess } from "../src/server.js";
import { SKILL_URI } from "../src/skill.js";
import { precheck } from "../src/precheck.js";
import { toAlertSpec, workoutSchema } from "../src/workout.js";

const SITE = "https://workout.example.dev";
const handler = createHandler({ site: SITE });

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const NORWEGIAN = {
  activity: "RUNNING",
  name: "Norwegian 4×4",
  warmup: { time: "10min" },
  blocks: [
    {
      repeat: 4,
      work: { time: "4:00" },
      rest: "3:00",
      alert: { kind: "heartRateZone", zone: 4 },
    },
  ],
  cooldown: { time: "5min" },
};

let id = 0;

/** A 2026-07-28 request: no handshake, version and capabilities on every call. */
async function modern(method: string, params: Json = {}, via = handler): Promise<Json> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": "2026-07-28",
    "mcp-method": method,
  };
  const name = params["name"] ?? params["uri"];
  if (typeof name === "string") headers["mcp-name"] = name;

  const response = await via.fetch(
    new Request(`${SITE}/mcp`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++id,
        method,
        params: {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
            "io.modelcontextprotocol/clientCapabilities": {
              extensions: { "io.modelcontextprotocol/skills": {} },
            },
          },
        },
      }),
    }),
  );
  const body = (await response.json()) as Json;
  assert.equal(body["error"], undefined, JSON.stringify(body["error"]));
  return body["result"] as Json;
}

/** A 2025-11-25 client, served statelessly: initialize, then its call. */
async function legacy(method: string, params: Json = {}): Promise<Json> {
  const post = (body: Json) =>
    handler.fetch(
      new Request(`${SITE}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-11-25",
        },
        body: JSON.stringify(body),
      }),
    );
  const response = await post({ jsonrpc: "2.0", id: ++id, method, params });
  const text = await response.text();
  // A stateless 2025 server may answer as one SSE event.
  const json = text.startsWith("{") ? text : (/^data: (.*)$/m.exec(text)?.[1] ?? "{}");
  const body = JSON.parse(json) as Json;
  assert.equal(body["error"], undefined, JSON.stringify(body["error"]));
  return body["result"] as Json;
}

describe("2026-07-28 clients", () => {
  it("discover the skills extension and the instructions, with cache hints", async () => {
    const result = await modern("server/discover");
    assert.ok(result["supportedVersions"].includes("2026-07-28"));
    assert.ok("io.modelcontextprotocol/skills" in result["capabilities"]["extensions"]);
    assert.match(result["instructions"], /full link/);
    assert.match(result["instructions"], new RegExp(SKILL_URI.replace(/[/.]/g, "\\$&")));
    assert.equal(typeof result["ttlMs"], "number");
  });

  it("list every tool, read-only except a local create", async () => {
    const result = await modern("tools/list");
    const names = result["tools"].map((t: Json) => t["name"]);
    assert.deepEqual(names, [
      "list_activities",
      "describe_activity",
      "validate_workout",
      "create_workout",
      "inspect_workout",
    ]);
    for (const tool of result["tools"]) {
      assert.ok(tool["title"], `${tool["name"]} has a title`);
      assert.equal(
        tool["annotations"]["title"],
        tool["title"],
        `${tool["name"]} repeats it in annotations`,
      );
      assert.deepEqual(
        {
          readOnlyHint: tool["annotations"]["readOnlyHint"],
          destructiveHint: tool["annotations"]["destructiveHint"],
          openWorldHint: tool["annotations"]["openWorldHint"],
        },
        { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        `${tool["name"]} spells out every hint`,
      );
    }
    // Directory reviews reject descriptions that steer the model or point at other tools.
    for (const tool of result["tools"]) {
      assert.doesNotMatch(tool["description"], /\b(always|never|first|you must)\b/i, tool["name"]);
      for (const other of names) {
        if (other !== tool["name"])
          assert.ok(!tool["description"].includes(other), `${tool["name"]} names ${other}`);
      }
    }
    assert.ok(result["ttlMs"] > 0);
    assert.equal(result["cacheScope"], "public");
  });

  it("get back a link that is the workout, and told to show it", async () => {
    const result = await modern("tools/call", { name: "create_workout", arguments: NORWEGIAN });
    assert.notEqual(result["isError"], true);

    const { link, fileName } = result["structuredContent"];
    assert.ok(link.startsWith(`${SITE}/#w=`));
    assert.equal(fileName, "norwegian-4-4.workout");

    const text: string = result["content"][0]["text"];
    assert.ok(text.includes(link), "the link must be in the text the model reads");
    assert.match(text, /Give the user the markdown link below on its own line/);
    // The link text may follow the chat's language; the URL may not change.
    assert.match(text, /link text in the language you are speaking/);
    assert.match(text, /copy the URL in the parentheses exactly as it is/);

    const inbound = readWorkoutLink(link.slice(link.indexOf("#")));
    assert.ok(inbound !== undefined);
    const custom = decode(inbound.bytes).customWorkout!;
    assert.equal(custom.displayName, "Norwegian 4×4");
    assert.equal(steps(custom).length, 4);
  });

  it("get a tool error, naming the step, for what the sport cannot do", async () => {
    const result = await modern("tools/call", {
      name: "create_workout",
      arguments: {
        activity: "SWIMMING",
        blocks: [{ repeat: 4, work: { distance: "100" }, alert: { kind: "power", watts: 200 } }],
      },
    });
    assert.equal(result["isError"], true);
    assert.match(result["content"][0]["text"], /block 1: SWIMMING has no power target/);
  });

  it("validate with a structured verdict", async () => {
    const result = await modern("tools/call", {
      name: "validate_workout",
      arguments: {
        activity: "CYCLING",
        location: "indoor",
        blocks: [{ work: { distance: "20km" } }],
      },
    });
    assert.equal(result["structuredContent"]["valid"], false);
    assert.equal(result["structuredContent"]["errors"].length, 1);
  });

  it("refuse in validate what create would refuse", async () => {
    const result = await modern("tools/call", {
      name: "validate_workout",
      arguments: {
        activity: "RUNNING",
        blocks: [{ work: { time: "5min" }, alert: { kind: "pace", pace: "0:00/km" } }],
      },
    });
    assert.equal(result["structuredContent"]["valid"], false);
  });

  it("read back a link", async () => {
    const created = await modern("tools/call", { name: "create_workout", arguments: NORWEGIAN });
    const result = await modern("tools/call", {
      name: "inspect_workout",
      arguments: { source: created["structuredContent"]["link"] },
    });
    assert.match(result["content"][0]["text"], /^Norwegian 4×4 — RUNNING\n {2}warmup/);
  });

  it("read back repeats and targets, not just the steps", async () => {
    const inspect = async (args: Json) => {
      const created = await modern("tools/call", { name: "create_workout", arguments: args });
      const result = await modern("tools/call", {
        name: "inspect_workout",
        arguments: { source: created["structuredContent"]["link"] },
      });
      return result["content"][0]["text"] as string;
    };

    assert.equal(
      await inspect(NORWEGIAN),
      [
        "Norwegian 4×4 — RUNNING",
        "  warmup    10:00",
        "  repeat 4×",
        "    work      4:00 · heart rate zone 4",
        "    recovery  3:00",
        "  cooldown  5:00",
        "total 43:00",
      ].join("\n"),
    );

    assert.equal(
      await inspect({
        activity: "RUNNING",
        blocks: [
          {
            work: { distance: "5km" },
            alert: { kind: "paceRange", from: "4:40/km", to: "4:30/km" },
          },
        ],
      }),
      ["Workout — RUNNING", "  work      5 km · pace 4:30–4:40/km", "total 5 km"].join("\n"),
    );
  });

  it("count the repeats as well as the distinct steps", async () => {
    const created = await modern("tools/call", { name: "create_workout", arguments: NORWEGIAN });
    assert.equal(created["structuredContent"]["steps"], 4);
    assert.equal(created["structuredContent"]["stepsWithRepeats"], 10);
    assert.match(created["content"][0]["text"], /4 steps \(10 with the repeats\)/);
  });

  it("read paces back in miles when the workout is in miles", async () => {
    const created = await modern("tools/call", {
      name: "create_workout",
      arguments: {
        activity: "RUNNING",
        blocks: [
          { work: { distance: "1mi" }, repeat: 3, alert: { kind: "pace", pace: "7:15/mi" } },
        ],
      },
    });
    const result = await modern("tools/call", {
      name: "inspect_workout",
      arguments: { source: created["structuredContent"]["link"] },
    });
    assert.match(result["content"][0]["text"], /1 mi · pace 7:15\/mi/);
  });

  it("describe a sport in the names create_workout takes", async () => {
    const result = await modern("tools/call", {
      name: "describe_activity",
      arguments: { activity: "SWIMMING" },
    });
    const text: string = result["content"][0]["text"];
    assert.match(text, /goals: {3}distance, distance \+ sendOff, time, open/);
    assert.match(text, /targets: heartRateZone, heartRateRange/);
    assert.doesNotMatch(text, /DISTANCE_TIME|display_name|HEART_RATE/);
  });

  it("give the total time of a timed session", async () => {
    const created = await modern("tools/call", { name: "create_workout", arguments: NORWEGIAN });
    assert.equal(created["structuredContent"]["totalTime"], "43:00");
    assert.match(created["content"][0]["text"], /, total 43:00 /);
  });

  it("add metres into kilometres for a run", async () => {
    const created = await modern("tools/call", {
      name: "create_workout",
      arguments: {
        activity: "RUNNING",
        blocks: [{ work: { distance: "800m" }, repeat: 8, rest: { distance: "400m" } }],
      },
    });
    assert.equal(created["structuredContent"]["totalDistance"], "9.6 km");
  });

  it("read a link that was wrapped, encoded or cut off", async () => {
    const created = await modern("tools/call", { name: "create_workout", arguments: NORWEGIAN });
    const link: string = created["structuredContent"]["link"];
    const inspect = (source: string) =>
      modern("tools/call", { name: "inspect_workout", arguments: { source } });

    for (const source of [
      link.slice(0, 60) + "\n" + link.slice(60, 120) + "\n" + link.slice(120),
      link.replace("#", "%23"),
      `${link}\nSent from my iPhone`,
    ]) {
      const result = await inspect(source);
      assert.notEqual(
        result["isError"],
        true,
        `${JSON.stringify(source)}: ${result["content"][0]["text"]}`,
      );
    }

    const cut = await inspect(link.replace(/&n=.*/, "").slice(0, -12));
    assert.equal(cut["isError"], true);
    assert.match(cut["content"][0]["text"], /cut off or damaged/);
  });

  it("say so when a link is long", async () => {
    const blocks = Array.from({ length: 40 }, (_, i) => ({
      work: { distance: `${200 + i * 10}m` },
      repeat: 2,
      rest: "1:00",
      label: `Interval ${i + 1} at threshold pace`,
      alert: { kind: "paceRange", from: "4:20/km", to: "4:40/km" },
    }));
    const created = await modern("tools/call", {
      name: "create_workout",
      arguments: { activity: "RUNNING", blocks },
    });
    assert.match(created["content"][0]["text"], /This link is [\d,]+ characters/);
  });

  it("refuse a workout too big for a link a chat can carry", async () => {
    const step = (i: number) => ({
      distance: "400m",
      label: `Interval step label number ${i}`,
      alert: { kind: "paceRange", from: "4:20/km", to: "4:40/km" },
    });
    const blocks = Array.from({ length: 30 }, () => ({
      repeat: 2,
      steps: Array.from({ length: 10 }, (_, i) => step(i)),
    }));
    const result = await modern("tools/call", {
      name: "validate_workout",
      arguments: { activity: "RUNNING", blocks },
    });
    assert.equal(result["structuredContent"]["valid"], false);
    assert.match(result["structuredContent"]["errors"][0], /too big for a link/);
  });

  it("report schema problems in the same verdict as every other, counting from one", async () => {
    const errors = async (args: Json) => {
      const result = await modern("tools/call", { name: "validate_workout", arguments: args });
      assert.notEqual(result["isError"], true);
      assert.equal(result["structuredContent"]["valid"], false);
      return result["structuredContent"]["errors"] as string[];
    };
    assert.deepEqual(
      await errors({
        activity: "RUNNING",
        blocks: [{ work: { time: "5min" } }, { work: { time: "5min" }, reps: 4 }],
      }),
      ['block 2: a block has no field "reps"; use repeat'],
    );
    assert.deepEqual(
      await errors({
        activity: "RUNNING",
        blocks: [{ work: { time: "5min" }, rest: { distance: "200m", foo: 1 } }],
      }),
      ['block 1 rest: a rest step has no field "foo"'],
    );
    assert.deepEqual(await errors({ activity: "running", blocks: [] }), [
      "activity: activity is one of the names list_activities gives, in capitals, e.g. RUNNING",
      "blocks: is empty: give at least one block",
    ]);
    assert.deepEqual(
      await errors({ activity: "RUNNING", blocks: [{ work: { time: "5min" } }], sport: "x" }),
      ['the workout has no field "sport"; use activity'],
    );

    const created = await modern("tools/call", {
      name: "create_workout",
      arguments: { activity: "RUNNING", blocks: [{ work: { time: "5min" } }], sport: "x" },
    });
    assert.equal(created["isError"], true);
    assert.equal(
      created["content"][0]["text"],
      'Not built:\n  the workout has no field "sport"; use activity',
    );
  });

  it("state the target schema once, not in every place a target goes", async () => {
    const list = await modern("tools/list");
    const create = list["tools"].find((t: Json) => t["name"] === "create_workout");
    assert.ok(create["inputSchema"]["$defs"]["Target"]);
    // 23.5 KB before the targets moved to $defs, with fewer features.
    assert.ok(JSON.stringify(list["tools"]).length < 18000);
  });

  it("still read a link passed the 0.5 way, as link", async () => {
    const created = await modern("tools/call", { name: "create_workout", arguments: NORWEGIAN });
    const result = await modern("tools/call", {
      name: "inspect_workout",
      arguments: { link: created["structuredContent"]["link"] },
    });
    assert.notEqual(result["isError"], true);
    assert.match(result["content"][0]["text"], /^Norwegian 4×4 — RUNNING\n/);
  });

  it("list, get and read the skill", async () => {
    const listed = await modern("skills/list");
    assert.equal(listed["skills"].length, 1);
    const skill = listed["skills"][0];
    assert.equal(skill["uri"], SKILL_URI);
    assert.equal(skill["frontmatter"]["name"], "apple-watch-workouts");
    const files = skill["resources"].map((r: Json) => r["uri"]);
    assert.ok(files.some((uri: string) => uri.endsWith("references/examples.md")));

    const got = await modern("skills/get", { uri: SKILL_URI });
    assert.equal(got["skill"]["uri"], SKILL_URI);

    const read = await modern("resources/read", { uri: SKILL_URI });
    assert.match(read["contents"][0]["text"], /## The one rule: show the link/);
  });

  it("can get the skill as a prompt instead", async () => {
    const result = await modern("prompts/get", {
      name: "plan_workout",
      arguments: { request: "a Norwegian 4×4 on the bike" },
    });
    const text: string = result["messages"][0]["content"]["text"];
    assert.match(text, /The one rule: show the link/);
    assert.match(text, /# Worked examples/);
    assert.match(text, /Build this workout: a Norwegian 4×4 on the bike$/);
  });
});

describe("the local server", () => {
  /** A disk holding whatever create_workout wrote, read back by path. */
  function fakeDisk(files = new Map<string, Uint8Array>()) {
    const local: LocalAccess = {
      write(path, bytes) {
        files.set(path, bytes);
        return path;
      },
      read(path) {
        const bytes = files.get(path);
        if (bytes === undefined) throw new Error(`no such file ${path}`);
        return bytes;
      },
      validate: () => ({ errors: [], warnings: [] }),
      qr: () => undefined,
    };
    return createMcpHandler(() => buildServer({ site: SITE, local }));
  }

  it("reads a file whose name has a # in it, rather than taking it for a link", async () => {
    const local = fakeDisk();
    for (const path of ["~/Run #2.workout", "./new=plan.workout"]) {
      await modern(
        "tools/call",
        { name: "create_workout", arguments: { ...NORWEGIAN, outputPath: path } },
        local,
      );
      const result = await modern(
        "tools/call",
        { name: "inspect_workout", arguments: { source: path } },
        local,
      );
      assert.notEqual(result["isError"], true, result["content"][0]["text"]);
      assert.match(result["content"][0]["text"], /^Norwegian 4×4 — RUNNING\n/);
    }
  });

  it("still hands over the link when the file cannot be written", async () => {
    const local: LocalAccess = {
      write() {
        throw new Error("ENOENT: no such directory");
      },
      read() {
        throw new Error("unused");
      },
      validate: () => ({ errors: [], warnings: [] }),
      qr: () => undefined,
    };
    const result = await modern(
      "tools/call",
      { name: "create_workout", arguments: { ...NORWEGIAN, outputPath: "/nope/x.workout" } },
      createMcpHandler(() => buildServer({ site: SITE, local })),
    );
    assert.notEqual(result["isError"], true);
    assert.match(result["structuredContent"]["warnings"][0], /^Could not write \/nope\/x\.workout/);
    assert.match(result["content"][0]["text"], /\[Open the workout\]\(https:/);
  });

  it("hands over the link as a markdown link to paste", async () => {
    const created = await modern("tools/call", { name: "create_workout", arguments: NORWEGIAN });
    const link: string = created["structuredContent"]["link"];
    const markdown = `[Open the workout](${link})`;
    assert.equal(created["structuredContent"]["markdown"], markdown);
    assert.ok(created["content"][0]["text"].includes(`\n\n${markdown}`));
  });

  it("keeps the markdown link whole when the name has parentheses", async () => {
    const created = await modern("tools/call", {
      name: "create_workout",
      arguments: { ...NORWEGIAN, name: "Hills :) (easy" },
    });
    const markdown: string = created["structuredContent"]["markdown"];
    const target = /^\[Open the workout\]\(([^()\s]+)\)$/.exec(markdown)?.[1];
    assert.ok(target !== undefined, `not one whole markdown link: ${markdown}`);
    const inbound = readWorkoutLink(target.slice(target.indexOf("#")));
    assert.equal(inbound?.title, "Hills :) (easy");
  });

  it("describes a single-goal workout's sport and goal", async () => {
    const { readFileSync } = await import("node:fs");
    const bytes = new Uint8Array(
      readFileSync(new URL("../../../../testdata/360_cal_cycling.workout", import.meta.url)),
    );
    const local = fakeDisk(new Map([["cal.workout", bytes]]));
    const result = await modern(
      "tools/call",
      { name: "inspect_workout", arguments: { source: "cal.workout" } },
      local,
    );
    assert.match(result["content"][0]["text"], /— CYCLING\n {2}one goal: 360 kcal/);
  });

  it("says when a file carries fields this schema does not model", async () => {
    const created = await modern("tools/call", { name: "create_workout", arguments: NORWEGIAN });
    const link: string = created["structuredContent"]["link"];
    const bytes = readWorkoutLink(link.slice(link.indexOf("#")))!.bytes;
    // Field 999, varint 1: what a newer watchOS might add at the top level.
    const newer = new Uint8Array([...bytes, 0xb8, 0x3e, 0x01]);

    const local = fakeDisk(new Map([["newer.workout", newer]]));
    const result = await modern(
      "tools/call",
      { name: "inspect_workout", arguments: { source: "newer.workout" } },
      local,
    );
    assert.match(result["content"][0]["text"], /does not model: 1\n {2}\$ field 999 \(varint\)/);
  });
});

describe("handle, the 0.5 entry point", () => {
  it("builds links on whichever site it is given, call by call", async () => {
    for (const site of ["https://a.example.dev", "https://b.example.dev"]) {
      const via = { fetch: (request: Request) => handle(request, { site }) };
      const result = await modern(
        "tools/call",
        { name: "create_workout", arguments: NORWEGIAN },
        via as typeof handler,
      );
      assert.ok(result["structuredContent"]["link"].startsWith(`${site}/#w=`));
    }
  });
});

describe("2025-11-25 clients", () => {
  it("still initialize and build a workout", async () => {
    const init = await legacy("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "old", version: "1" },
    });
    assert.equal(init["serverInfo"]["name"], "dotworkout");
    assert.match(init["instructions"], /full link/);

    const result = await legacy("tools/call", { name: "create_workout", arguments: NORWEGIAN });
    assert.ok(result["structuredContent"]["link"].startsWith(`${SITE}/#w=`));
  });
});

describe("paces", () => {
  it("become metres per second, slower end first whichever way they are written", () => {
    assert.deepEqual(toAlertSpec({ kind: "pace", pace: "5:00/km" }), {
      kind: "speed",
      metersPerSecond: 1000 / 300,
    });
    const band = toAlertSpec({ kind: "paceRange", from: "4:30/km", to: "4:40/km" });
    assert.equal(band.kind, "speedRange");
    if (band.kind === "speedRange") {
      assert.equal(band.slower, 1000 / 280);
      assert.equal(band.faster, 1000 / 270);
    }
    const mile = toAlertSpec({ kind: "pace", pace: "8:00/mi" });
    assert.equal(mile.kind === "speed" && mile.metersPerSecond, 1609.344 / 480);
  });

  it("are refused unless written m:ss, rather than read as seconds", () => {
    for (const pace of ["5/km", "4:5/km", "1:04:30/km", "4:75/km", "0:30/km", "59:59/km"]) {
      const result = precheck(
        workoutSchema.parse({
          activity: "RUNNING",
          blocks: [{ work: { time: "10min" }, alert: { kind: "pace", pace } }],
        }),
      );
      assert.equal(result.errors.length, 1, `${pace}: ${JSON.stringify(result.errors)}`);
      assert.match(result.errors[0]!, /^block 1 pace: /);
    }
  });

  it("take the ways people write them", () => {
    for (const pace of ["4:30 min/km", "7:15/mile", "7:15 per mile", "4:30/k", "4:30 /km"]) {
      const result = precheck(
        workoutSchema.parse({
          activity: "RUNNING",
          blocks: [{ work: { time: "10min" }, alert: { kind: "pace", pace } }],
        }),
      );
      assert.deepEqual(result.errors, [], pace);
    }
  });
});
