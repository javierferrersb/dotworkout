import { capabilitiesFor, findSport, parseDistance, parseDuration } from "@dotworkout/domain";
import { METRIC_OF, goalName, goalNames, kindsFor, targetNames } from "./vocabulary.js";
import { paceSpeed, type AlertInput, type WorkoutSpec } from "./workout.js";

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

/** Above this a repeat count is more likely a slip than a plan. */
const MANY_REPEATS = 100;

/** Past this a name is hard to read on the Watch's small screen. */
const LONG_NAME = 40;

type Step = { distance: string } | { time: string } | { open: true };

function goalKind(step: Step, sendOff: string | undefined): string {
  if ("open" in step) return "OPEN";
  if ("time" in step) return "TIME";
  return sendOff === undefined ? "DISTANCE" : "DISTANCE_TIME";
}

export function precheck(spec: WorkoutSpec): Precheck {
  const errors: string[] = [];
  const warnings: string[] = [];

  const sport = findSport(spec.activity);
  if (sport === undefined) return { errors: [`Unknown activity ${spec.activity}`], warnings };

  const fallback = sport.locations[0] ?? "outdoor";
  let location = spec.location ?? fallback;
  if (!sport.locations.includes(location)) {
    errors.push(
      spec.activity === "SWIMMING"
        ? `SWIMMING has no "${location}" location: a pool swim is stored as outdoor, so leave location out.`
        : `${spec.activity} is only offered ${sport.locations.join(" or ")}, not ${location}: leave location out.`,
    );
    // Keep checking the rest against what the sport does offer.
    location = fallback;
  }

  const can = capabilitiesFor(spec.activity, location);
  const where = location === "indoor" ? `${spec.activity} indoors` : spec.activity;
  const sendOffs = (can.goals as readonly string[]).includes("DISTANCE_TIME");

  /** Runs a parser, turning its error into one that names the step and field. */
  const parse = (label: string, field: string, run: () => unknown) => {
    try {
      run();
    } catch (error) {
      errors.push(`${label} ${field}: ${(error as Error).message}`);
    }
  };

  const checkStep = (label: string, step: Step, sendOff: string | undefined) => {
    if ("distance" in step) {
      parse(label, "distance", () => parseDistance(step.distance, sport.defaultUnit));
      // "400" on a run is 400 km: the sport's default unit, not metres. Nobody
      // means that, and the file would be valid, so nothing else would say so.
      const bare = /^\s*(\d+(?:\.\d+)?)\s*$/.exec(step.distance);
      if (bare !== null && sport.defaultUnit !== "m" && Number(bare[1]) >= 50) {
        warnings.push(
          `${label}: "${step.distance}" is ${bare[1]} ${sport.defaultUnit}, because ${spec.activity} defaults to ${sport.defaultUnit}. Write "${bare[1]}m" if you meant metres.`,
        );
      }
    }
    if ("time" in step) parse(label, "time", () => parseDuration(step.time));

    if (sendOff !== undefined) {
      parse(label, "sendOff", () => parseDuration(sendOff));
      if (!sendOffs) {
        errors.push(
          `${label}: sendOff is for swimming only. On ${spec.activity}, use rest for the recovery after each repetition.`,
        );
        return;
      }
      if (!("distance" in step)) {
        errors.push(
          `${label}: sendOff needs a distance goal, like { "distance": "100m" } with "sendOff": "2:00", but this step's goal is ${"time" in step ? "time" : "open"}.`,
        );
        return;
      }
    }

    const goal = goalKind(step, sendOff);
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
          parse(label, "pace", () => {
            const speed = paceSpeed(text);
            if (!Number.isFinite(speed)) throw new Error(`"${text}" is not a pace`);
          });
        }
        return;
      default:
        return;
    }
  };

  const checkAlert = (label: string, alert: AlertInput | undefined) => {
    if (alert === undefined) return;
    checkValues(label, alert);
    const metric = METRIC_OF[alert.kind];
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

  if (spec.name !== undefined && [...spec.name].length > LONG_NAME) {
    warnings.push(
      `The name is ${[...spec.name].length} characters. One under ${LONG_NAME} is easier to read on the Watch.`,
    );
  }

  if (spec.warmup !== undefined) {
    checkStep("warmup", spec.warmup, spec.warmup.sendOff);
    checkAlert("warmup", spec.warmup.alert);
  }
  spec.blocks.forEach((block, at) => {
    const label = `block ${at + 1}`;
    checkStep(label, block.work, block.sendOff);
    if (block.rest !== undefined) parse(label, "rest", () => parseDuration(block.rest!));
    checkAlert(label, block.alert);
    if (block.repeat >= MANY_REPEATS) {
      warnings.push(`${label}: repeat ${block.repeat} is a lot of repetitions; check the count.`);
    }
  });
  if (spec.cooldown !== undefined) {
    checkStep("cooldown", spec.cooldown, spec.cooldown.sendOff);
    checkAlert("cooldown", spec.cooldown.alert);
  }

  return { errors, warnings };
}
