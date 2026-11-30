import { deepStrictEqual, ok } from "node:assert/strict";
import { describe, it } from "node:test";
import { precheck } from "../src/precheck.js";
import type { WorkoutSpec } from "../src/workout.js";

const spec = (over: Partial<WorkoutSpec>): WorkoutSpec =>
  ({
    activity: "SWIMMING",
    blocks: [{ repeat: 8, work: { distance: "50" } }],
    ...over,
  }) as WorkoutSpec;

describe("the matrix, checked against the request", () => {
  it("passes a swim built the way swimming works", () => {
    const result = precheck(
      spec({
        warmup: { distance: "400" },
        blocks: [{ repeat: 8, work: { distance: "50" }, sendOff: "1:00" }],
        cooldown: { distance: "200" },
      }),
    );
    deepStrictEqual(result.errors, []);
    deepStrictEqual(result.warnings, []);
  });

  it("refuses a send-off on a sport that has no send-off", () => {
    const result = precheck(
      spec({
        activity: "RUNNING",
        blocks: [{ repeat: 4, work: { distance: "400" }, sendOff: "2:00" }],
      }),
    );
    ok(
      result.errors.some((e) => e.startsWith("block 1: sendOff is for swimming only")),
      `expected a swimming-only sendOff error, got ${JSON.stringify(result.errors)}`,
    );
  });

  it("refuses a distance goal on an indoor bike, which measures no distance", () => {
    const result = precheck(
      spec({
        activity: "CYCLING",
        location: "indoor",
        blocks: [{ repeat: 4, work: { distance: "1000" } }],
      }),
    );
    ok(
      result.errors.some((e) => e.includes("has no distance goal")),
      `expected a DISTANCE error, got ${JSON.stringify(result.errors)}`,
    );
  });

  it("allows a time goal on that same indoor bike", () => {
    const result = precheck(
      spec({
        activity: "CYCLING",
        location: "indoor",
        blocks: [{ repeat: 4, work: { time: "5:00" } }],
      }),
    );
    deepStrictEqual(result.errors, []);
  });

  it("refuses a power target on a swim", () => {
    const result = precheck(
      spec({
        blocks: [{ repeat: 4, work: { distance: "100" }, alert: { kind: "power", watts: 200 } }],
      }),
    );
    ok(
      result.errors.some((e) => e.includes("has no power target")),
      `expected a power error, got ${JSON.stringify(result.errors)}`,
    );
  });

  it("allows a heart-rate target on a swim", () => {
    const result = precheck(
      spec({
        blocks: [
          { repeat: 4, work: { distance: "100" }, alert: { kind: "heartRateZone", zone: 3 } },
        ],
      }),
    );
    deepStrictEqual(result.errors, []);
  });

  it("names the block that is wrong, not just the workout", () => {
    const result = precheck(
      spec({
        blocks: [
          { repeat: 4, work: { distance: "100" } },
          { repeat: 4, work: { distance: "100" }, alert: { kind: "power", watts: 200 } },
        ],
      }),
    );
    ok(
      result.errors.some((e) => e.includes("block 2")),
      JSON.stringify(result.errors),
    );
  });

  it("checks the warm up and the cool down too, not only the sets", () => {
    const warm = precheck(
      spec({ warmup: { distance: "400", alert: { kind: "power", watts: 200 } } }),
    );
    ok(
      warm.errors.some((e) => e.includes("warmup")),
      JSON.stringify(warm.errors),
    );

    const cool = precheck(
      spec({ cooldown: { distance: "200", alert: { kind: "power", watts: 200 } } }),
    );
    ok(
      cool.errors.some((e) => e.includes("cooldown")),
      JSON.stringify(cool.errors),
    );
  });

  it("builds a sport offered in one place there, with a warning, whatever location was asked", () => {
    const result = precheck(spec({ activity: "SWIMMING", location: "indoor" }));
    deepStrictEqual(result.errors, []);
    ok(
      result.warnings.some((w) => w.startsWith("A pool swim is stored as outdoor")),
      JSON.stringify(result.warnings),
    );
    const yoga = precheck(
      spec({
        activity: "YOGA",
        location: "outdoor",
        blocks: [{ repeat: 1, work: { time: "20min" } }],
      }),
    );
    deepStrictEqual(yoga.errors, []);
    ok(
      yoga.warnings.some((w) => w.startsWith("YOGA is only offered indoor")),
      JSON.stringify(yoga.warnings),
    );
  });

  it("says so plainly when the activity is not one we know", () => {
    const result = precheck(spec({ activity: "QUIDDITCH" as WorkoutSpec["activity"] }));
    deepStrictEqual(result.errors, ["Unknown activity QUIDDITCH"]);
  });

  it("says a send-off needs a distance when it is put on a time goal", () => {
    const result = precheck(
      spec({ blocks: [{ repeat: 1, work: { time: "5min" }, sendOff: "2:00" }] }),
    );
    deepStrictEqual(result.errors, [
      'block 1: sendOff needs a distance goal, like { "distance": "100m" } with "sendOff": "2:00", but this step\'s goal is time.',
    ]);
  });

  it("reports every problem in one go, each with its step", () => {
    const result = precheck(
      spec({
        activity: "CYCLING",
        blocks: [
          { repeat: 1, work: { time: "0:00" } },
          { repeat: 1, work: { time: "banana" } },
          { repeat: 2, work: { time: "2min" }, rest: "nope" },
          { repeat: 1, work: { time: "5min" }, alert: { kind: "power", watts: -50 } },
        ],
        cooldown: { distance: "0km" },
      }),
    );
    const steps = result.errors.map((e) => e.split(" ").slice(0, 3).join(" "));
    deepStrictEqual(steps, [
      "block 1 time:",
      "block 2 time:",
      "block 3 rest:",
      "block 4: -50",
      "cooldown distance: Distance",
    ]);
  });

  it("still names a build error after a matrix error", () => {
    const result = precheck(
      spec({
        blocks: [
          { repeat: 4, work: { distance: "100" }, alert: { kind: "power", watts: 200 } },
          { repeat: 1, work: { time: "5min" }, sendOff: "2:00" },
        ],
      }),
    );
    ok(
      result.errors.some((e) => e.startsWith("block 1:")),
      JSON.stringify(result.errors),
    );
    ok(
      result.errors.some((e) => e.startsWith("block 2: sendOff")),
      JSON.stringify(result.errors),
    );
  });

  it("refuses targets no Watch takes", () => {
    const bad = [
      { kind: "heartRateRange", from: 0, to: 400 },
      { kind: "power", watts: 0 },
      { kind: "cadence", perMinute: 0 },
      { kind: "kmhRange", from: 0, to: 30 },
    ] as const;
    for (const alert of bad) {
      const result = precheck(
        spec({ activity: "CYCLING", blocks: [{ repeat: 1, work: { time: "5min" }, alert }] }),
      );
      ok(result.errors.length === 1, `${JSON.stringify(alert)}: ${JSON.stringify(result.errors)}`);
    }
  });

  it("takes a range written high to low", () => {
    const result = precheck(
      spec({
        activity: "CYCLING",
        blocks: [
          {
            repeat: 1,
            work: { time: "5min" },
            alert: { kind: "heartRateRange", from: 170, to: 150 },
          },
          { repeat: 1, work: { time: "5min" }, alert: { kind: "powerRange", from: 250, to: 200 } },
        ],
      }),
    );
    deepStrictEqual(result.errors, []);
  });

  it("warns about a repeat count that looks like a slip, and a long name", () => {
    const result = precheck(
      spec({
        name: "A very long workout name that goes on and on and on",
        blocks: [{ repeat: 500, work: { distance: "50" } }],
      }),
    );
    deepStrictEqual(result.errors, []);
    ok(
      result.warnings.some((w) => w.startsWith("block 1: repeat 500")),
      JSON.stringify(result.warnings),
    );
    ok(
      result.warnings.some((w) => w.startsWith("The name is")),
      JSON.stringify(result.warnings),
    );
  });

  it("speaks the schema's names, not the matrix's", () => {
    const result = precheck(
      spec({
        activity: "YOGA",
        blocks: [
          { repeat: 1, work: { distance: "1km" }, alert: { kind: "pace", pace: "5:00/km" } },
        ],
      }),
    );
    for (const error of result.errors) {
      ok(!/DISTANCE|SPEED|HEART_RATE|TIME|OPEN/.test(error), error);
    }
    ok(
      result.errors.some((e) => e.includes("It offers: heartRateZone, heartRateRange")),
      JSON.stringify(result.errors),
    );
  });

  it("will not guess whether 200m is metres or minutes", () => {
    const result = precheck(
      spec({
        activity: "RUNNING",
        blocks: [{ repeat: 8, work: { distance: "400m" }, rest: "200m" }],
      }),
    );
    deepStrictEqual(result.errors, [
      'block 1 rest: "200m" could be metres or minutes. Write "200min" for minutes; a distance is { "distance": "200m" }.',
    ]);
  });

  it("checks every step of a multi-step repeat and its rests", () => {
    const result = precheck(
      spec({
        activity: "CYCLING",
        location: "indoor",
        blocks: [
          {
            repeat: 3,
            steps: [
              { time: "5min", alert: { kind: "power", watts: 250 } },
              { distance: "1km", recovery: true },
            ],
          },
          {
            repeat: 2,
            work: { time: "1min" },
            rest: { time: "1min", alert: { kind: "kmh", kmh: 20 } },
          },
        ],
      }),
    );
    deepStrictEqual(result.errors, [
      "block 1 step 2: CYCLING indoors has no distance goal. It offers: time, open.",
      "block 2 rest: CYCLING indoors has no kmh target. It offers: heartRateZone, heartRateRange, cadence, cadenceRange, power, powerRange.",
    ]);
  });

  it("reports a target the sport does not take once, not with a quibble about its value", () => {
    const result = precheck(
      spec({
        blocks: [
          { repeat: 4, work: { distance: "100m" }, alert: { kind: "pace", pace: "1:40/100m" } },
        ],
      }),
    );
    deepStrictEqual(result.errors, [
      "block 1: SWIMMING has no pace target. It offers: heartRateZone, heartRateRange.",
    ]);
  });

  it("warns about a send-off no swimmer could make, and a step over a day", () => {
    const fast = precheck(
      spec({ blocks: [{ repeat: 4, work: { distance: "400m" }, sendOff: "0:20" }] }),
    );
    deepStrictEqual(fast.errors, []);
    ok(
      fast.warnings.some((w) => w.includes("faster than any swimmer")),
      JSON.stringify(fast.warnings),
    );
    const fine = precheck(
      spec({ blocks: [{ repeat: 4, work: { distance: "100m" }, sendOff: "1:30" }] }),
    );
    deepStrictEqual(fine.warnings, []);
    const long = precheck(
      spec({ activity: "CYCLING", blocks: [{ repeat: 1, work: { time: "30h" } }] }),
    );
    ok(
      long.warnings.some((w) => w.includes("over 24 hours")),
      JSON.stringify(long.warnings),
    );
  });
});
