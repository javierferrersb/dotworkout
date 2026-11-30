import { capabilitiesFor, findSport, type DistanceUnit } from "@dotworkout/domain";
import { readDistance, readDuration, readPace } from "./units.js";
import { METRIC_OF, goalName, goalNames, kindsFor, targetNames } from "./vocabulary.js";
import {
  locationFor,
  planOf,
  type AlertInput,
  type PlanStep,
  type WorkoutSpec,
} from "./workout.js";

/**
 * Everything wrong with a request, each problem naming the step it is in.
 *
 * `validateWorkout` inspects a finished protobuf, which drags in protovalidate
 * and its CEL engine — around 375 ms of startup, which is most of a serverless
 * cold start — so the hosted server never runs it. Whatever the Watch would
 * refuse has to be caught here instead: the compatibility matrix, every
 * duration and distance, and targets no Watch accepts (0 W, 400 bpm). Checking
 * the request rather than the built message also lets each error name the
 * field the caller wrote, and lets one call report every problem at once.
 */
export interface Precheck {
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

/** Past these, a number is a typo or a unit mix-up, not a training target. */
const LIMITS = {
  heartRate: { min: 30, max: 250, unit: "bpm" },
  power: { min: 1, max: 3000, unit: "W" },
  cadence: { min: 1, max: 300, unit: "/min" },
  kmh: { min: 0.5, max: 150, unit: "km/h" },
} as const;

/** Longer than a day for one step is a unit slip, not a session. */
const DAY = 24 * 3600;

/** World-record 100 m freestyle is about 46 s; a send-off faster than this is a slip. */
const FASTEST_PER_100M = 45;

const METRES_PER: Record<string, number> = { m: 1, km: 1000, ft: 0.3048, yd: 0.9144, mi: 1609.344 };

function secondsOf(text: string): number | undefined {
  try {
    const duration = readDuration(text);
    return duration.value * (duration.unit === "h" ? 3600 : duration.unit === "min" ? 60 : 1);
  } catch {
    return undefined;
  }
}

function metresOf(text: string, unit: DistanceUnit): number | undefined {
  try {
    const distance = readDistance(text, unit);
    return distance.value * (METRES_PER[distance.unit] ?? 1);
  } catch {
    return undefined;
  }
}

/** Above this a repeat count is more likely a slip than a plan. */
const MANY_REPEATS = 100;

/** Past this a name is hard to read on the Watch's small screen. */
const LONG_NAME = 40;

function goalKind(step: PlanStep): string {
  if (step.goal.time !== undefined) return "TIME";
  if (step.goal.distance === undefined) return "OPEN";
  return step.sendOff === undefined ? "DISTANCE" : "DISTANCE_TIME";
}

export function precheck(spec: WorkoutSpec): Precheck {
  const errors: string[] = [];
  const warnings: string[] = [];

  const sport = findSport(spec.activity);
  if (sport === undefined) return { errors: [`Unknown activity ${spec.activity}`], warnings };

  const location = locationFor(spec);
  if (spec.location !== undefined && spec.location !== location) {
    warnings.push(
      spec.activity === "SWIMMING"
        ? `A pool swim is stored as outdoor, so it was built as outdoor; it makes no difference to the workout. Leave location out.`
        : `${spec.activity} is only offered ${location}, so it was built as ${location}; it makes no difference to the workout. Leave location out.`,
    );
  }

  const can = capabilitiesFor(spec.activity, location);
  const where = location === "indoor" ? `${spec.activity} indoors` : spec.activity;
  const sendOffs = (can.goals as readonly string[]).includes("DISTANCE_TIME");

  /** Runs a parser, turning its error into one that names the step and field. */
  const parse = (label: string, field: string, run: () => unknown) => {
    try {
      run();
    } catch (error) {
      errors.push(`${label}${field === "" ? "" : ` ${field}`}: ${(error as Error).message}`);
    }
  };

  const checkStep = (step: PlanStep) => {
    const label = step.where;
    const { distance, time } = step.goal;
    if (distance !== undefined) {
      parse(label, "distance", () => readDistance(distance, sport.defaultUnit));
      // "400" on a run is 400 km: the sport's default unit, not metres. Nobody
      // means that, and the file would be valid, so nothing else would say so.
      const bare = /^\s*(\d+(?:\.\d+)?)\s*$/.exec(distance);
      if (bare !== null && sport.defaultUnit !== "m" && Number(bare[1]) >= 50) {
        warnings.push(
          `${label}: "${distance}" is ${bare[1]} ${sport.defaultUnit}, because ${spec.activity} defaults to ${sport.defaultUnit}. Write "${bare[1]}m" if you meant metres.`,
        );
      }
    }
    if (time !== undefined) {
      parse(label, label.endsWith(" rest") ? "" : "time", () => readDuration(time));
      const seconds = secondsOf(time);
      if (seconds !== undefined && seconds > DAY) {
        warnings.push(`${label}: "${time}" is over 24 hours; check the unit.`);
      }
    }

    const sendOff = step.sendOff;
    if (sendOff !== undefined) {
      parse(label, "sendOff", () => readDuration(sendOff));
      if (!sendOffs) {
        errors.push(
          `${label}: sendOff is for swimming only. On ${spec.activity}, use rest for the recovery after each repetition.`,
        );
        return;
      }
      if (distance === undefined) {
        errors.push(
          `${label}: sendOff needs a distance goal, like { "distance": "100m" } with "sendOff": "2:00", but this step's goal is ${time !== undefined ? "time" : "open"}.`,
        );
        return;
      }
      // Faster than a world record is a slip, like ":20" for "2:00".
      const seconds = secondsOf(sendOff);
      const metres = metresOf(distance, sport.defaultUnit);
      if (
        seconds !== undefined &&
        metres !== undefined &&
        seconds / (metres / 100) < FASTEST_PER_100M
      ) {
        warnings.push(
          `${label}: leaving every ${sendOff} for ${distance} is faster than any swimmer; check the send-off.`,
        );
      }
    }

    const goal = goalKind(step);
    if (!(can.goals as readonly string[]).includes(goal)) {
      errors.push(
        `${label}: ${where} has no ${goalName(goal)} goal. It offers: ${goalNames(can.goals)}.`,
      );
    }
  };

  const outOfRange = (label: string, what: keyof typeof LIMITS, values: number[]) => {
    const { min, max, unit } = LIMITS[what];
    for (const value of values) {
      if (!Number.isFinite(value) || value < min || value > max) {
        errors.push(
          `${label}: ${value} ${unit} is not a ${what} target; use ${min}–${max} ${unit}.`,
        );
        return;
      }
    }
  };

  const checkValues = (label: string, alert: AlertInput) => {
    switch (alert.kind) {
      case "heartRateRange":
        return outOfRange(label, "heartRate", [alert.from, alert.to]);
      case "power":
        return outOfRange(label, "power", [alert.watts]);
      case "powerRange":
        return outOfRange(label, "power", [alert.from, alert.to]);
      case "cadence":
        return outOfRange(label, "cadence", [alert.perMinute]);
      case "cadenceRange":
        return outOfRange(label, "cadence", [alert.from, alert.to]);
      case "kmh":
        return outOfRange(label, "kmh", [alert.kmh]);
      case "kmhRange":
        return outOfRange(label, "kmh", [alert.from, alert.to]);
      case "pace":
      case "paceRange":
        for (const text of alert.kind === "pace" ? [alert.pace] : [alert.from, alert.to]) {
          parse(label, "pace", () => readPace(text));
        }
        return;
      default:
        return;
    }
  };

  const checkAlert = (label: string, alert: AlertInput | undefined) => {
    if (alert === undefined) return;
    const metric = METRIC_OF[alert.kind];
    const offered =
      metric === undefined ||
      (can.alerts as readonly string[]).includes(metric) ||
      (can.unverifiedAlerts as readonly string[]).includes(metric);
    // A target the sport does not take is one error, not that plus a quibble
    // about how its value was written.
    if (offered) checkValues(label, alert);
    if (metric === undefined) return;
    if ((can.alerts as readonly string[]).includes(metric)) {
      if (kindsFor(metric, spec.activity).includes(alert.kind)) return;
      // A pace on a bike or km/h on a run: the same speed target, shown the
      // other way. The Watch takes it; only the display differs.
      if (metric === "SPEED") return;
      errors.push(
        `${label}: ${where} has no ${alert.kind} target. It offers: ${targetNames(can.alerts, spec.activity)}.`,
      );
      return;
    }
    if ((can.unverifiedAlerts as readonly string[]).includes(metric)) {
      warnings.push(
        `${label}: ${where} with a ${alert.kind} target is unverified — allowed, untested.`,
      );
      return;
    }
    errors.push(
      `${label}: ${where} has no ${alert.kind} target. It offers: ${targetNames(can.alerts, spec.activity)}.`,
    );
  };

  const name = planOf(spec).name;
  if (name !== undefined && [...name].length > LONG_NAME) {
    warnings.push(
      `The name is ${[...name].length} characters. One under ${LONG_NAME} is easier to read on the Watch.`,
    );
  }

  const plan = planOf(spec);
  const check = (step: PlanStep) => {
    checkStep(step);
    checkAlert(step.where, step.alert);
  };
  if (plan.warmup !== undefined) check(plan.warmup);
  for (const block of plan.blocks) {
    block.steps.forEach(check);
    if (block.repeat >= MANY_REPEATS) {
      warnings.push(
        `${block.where}: repeat ${block.repeat} is a lot of repetitions; check the count.`,
      );
    }
  }
  if (plan.cooldown !== undefined) check(plan.cooldown);

  return { errors, warnings };
}
