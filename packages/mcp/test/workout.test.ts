import assert from "node:assert/strict";
import { test } from "node:test";
import { decode } from "@dotworkout/codec";
import { steps, totalDistance, validateWorkout } from "@dotworkout/domain";
import { buildWorkout, locationFor, toAlertSpec, workoutSchema } from "../src/workout.js";

test("a swim spec becomes a valid workout", () => {
  const bytes = buildWorkout({
    activity: "SWIMMING",
    name: "Thursday threshold",
    warmup: { distance: "400" },
    blocks: [
      { repeat: 8, work: { distance: "50" }, sendOff: "1:00", label: "Build" },
      { repeat: 4, work: { distance: "100" }, rest: ":20", label: "pull" },
    ],
    cooldown: { distance: "200" },
  }).toBytes();

  const binary = decode(bytes);
  const custom = binary.customWorkout;
  assert.ok(custom !== undefined);
  assert.equal(custom.displayName, "Thursday threshold");
  assert.equal(totalDistance(custom).total.byUnit[0]?.value, 1400);
  assert.deepEqual(
    steps(custom)
      .map((s) => s.label)
      .filter((l) => l !== undefined && l !== ""),
    ["Build", "pull"],
  );
});

test("authored units survive", () => {
  const bytes = buildWorkout({
    activity: "SWIMMING",
    blocks: [{ repeat: 1, work: { distance: "100 yd" } }],
  }).toBytes();

  const total = totalDistance(decode(bytes).customWorkout!).total;
  assert.equal(total.byUnit[0]?.unit, "yd");
  assert.equal(total.byUnit[0]?.value, 100);
});

test("an alert the sport does not offer is an error", () => {
  const binary = buildWorkout({
    activity: "SWIMMING",
    blocks: [{ repeat: 1, work: { distance: "100" }, alert: { kind: "power", watts: 250 } }],
  }).build();

  const result = validateWorkout(binary);
  assert.equal(result.ok, false);
  assert.equal(result.errors[0]?.code, "compat.alert_not_offered");
});

test("a bike takes every target the device offers", () => {
  const binary = buildWorkout({
    activity: "CYCLING",
    blocks: [{ repeat: 1, work: { time: "10:00" }, alert: { kind: "power", watts: 250 } }],
  }).build();

  const result = validateWorkout(binary);
  assert.equal(result.ok, true);
  assert.equal(result.warnings.length, 0, JSON.stringify(result.warnings));
});

test("ranges written high to low go in order, as the Watch needs them", () => {
  assert.deepEqual(toAlertSpec({ kind: "heartRateRange", from: 170, to: 150 }), {
    kind: "heartRateRange",
    from: 150,
    to: 170,
  });
  assert.deepEqual(toAlertSpec({ kind: "powerRange", from: 250, to: 200 }), {
    kind: "powerRange",
    from: 200,
    to: 250,
  });
  assert.deepEqual(toAlertSpec({ kind: "cadenceRange", from: 95, to: 85 }), {
    kind: "cadenceRange",
    from: 85,
    to: 95,
  });

  const bytes = buildWorkout({
    activity: "CYCLING",
    blocks: [
      { repeat: 1, work: { time: "5min" }, alert: { kind: "heartRateRange", from: 170, to: 150 } },
    ],
  }).toBytes({ skipValidation: true });
  assert.deepEqual(validateWorkout(decode(bytes)).errors, []);
});

const valid = (spec: unknown) => {
  const bytes = buildWorkout(workoutSchema.parse(spec)).toBytes({ skipValidation: true });
  const custom = decode(bytes).customWorkout!;
  return { custom, errors: validateWorkout(decode(bytes)).errors };
};

test("a rest can be a distance, open, or carry a target and a label", () => {
  const { custom, errors } = valid({
    activity: "RUNNING",
    blocks: [
      { repeat: 8, work: { distance: "400m" }, rest: { distance: "200m", label: "jog" } },
      { repeat: 4, work: { time: "3min" }, rest: { open: true } },
      {
        repeat: 3,
        work: { time: "5min" },
        rest: { time: "2min", alert: { kind: "heartRateZone", zone: 2 } },
      },
    ],
  });
  assert.deepEqual(errors, []);
  const recoveries = steps(custom).filter(
    (s) => s.position.kind === "block" && s.position.purpose === "recovery",
  );
  assert.deepEqual(
    recoveries.map((s) => s.goal.kind),
    ["distance", "open", "time"],
  );
  assert.equal(recoveries[0]!.label, "jog");
  assert.ok(recoveries[2]!.alert?.heartRateRangeAlert?.heartRateZone !== undefined);
});

test("a repeat can hold several steps, each with its own target", () => {
  const { custom, errors } = valid({
    activity: "RUNNING",
    blocks: [
      {
        repeat: 3,
        steps: [
          { distance: "1km", alert: { kind: "pace", pace: "4:00/km" }, label: "threshold" },
          { distance: "1km", alert: { kind: "pace", pace: "5:00/km" }, label: "float" },
          { time: "1min", recovery: true },
        ],
      },
    ],
  });
  assert.deepEqual(errors, []);
  const all = steps(custom);
  assert.equal(all.length, 3);
  assert.deepEqual(
    all.map((s) => [s.label ?? "", s.repetitions]),
    [
      ["threshold", 3],
      ["float", 3],
      ["", 3],
    ],
  );
});

test("the MCP's readings of 5k, 1h30m and decimal commas are what get stored", () => {
  const { custom } = valid({
    activity: "RUNNING",
    warmup: { time: "1h30m" },
    blocks: [{ work: { distance: "5k" } }, { work: { distance: "1,5 km" } }],
    cooldown: { distance: "half marathon" },
  });
  assert.deepEqual(
    steps(custom).map((s) => s.goal),
    [
      { kind: "time", duration: { value: 5400, unit: "s" } },
      { kind: "distance", distance: { value: 5, unit: "km" } },
      { kind: "distance", distance: { value: 1.5, unit: "km" } },
      { kind: "distance", distance: { value: 21.0975, unit: "km" } },
    ],
  );
});

test("a blank name is no name", () => {
  const { custom } = valid({
    activity: "RUNNING",
    name: "  \n ",
    blocks: [{ work: { time: "5min" } }],
  });
  assert.ok(custom.displayName === undefined || custom.displayName === "");
});

test("a sport offered in one place is stored there, whatever was asked", () => {
  assert.equal(locationFor({ activity: "SWIMMING", location: "indoor" }), "outdoor");
  assert.equal(locationFor({ activity: "YOGA", location: "outdoor" }), "indoor");
  assert.equal(locationFor({ activity: "YOGA" }), "indoor");
  assert.equal(locationFor({ activity: "CYCLING", location: "indoor" }), "indoor");
});

test("a workout far past any real session is refused before it becomes a link", () => {
  const blocks = Array.from({ length: 101 }, () => ({ work: { time: "1min" } }));
  assert.equal(workoutSchema.safeParse({ activity: "RUNNING", blocks }).success, false);
  assert.equal(
    workoutSchema.safeParse({ activity: "RUNNING", blocks: blocks.slice(0, 100) }).success,
    true,
  );
  const steps = Array.from({ length: 21 }, () => ({ time: "1min" }));
  assert.equal(
    workoutSchema.safeParse({ activity: "RUNNING", blocks: [{ repeat: 2, steps }] }).success,
    false,
  );
});
