import assert from "node:assert/strict";
import { test } from "node:test";
import { decode } from "@dotworkout/codec";
import { steps, totalDistance, validateWorkout } from "@dotworkout/domain";
import { buildWorkout, toAlertSpec } from "../src/workout.js";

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
