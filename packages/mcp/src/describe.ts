import {
  CustomWorkout_ActivityType,
  CustomWorkout_LocationType,
  SpeedAlert_Speed_SpeedUnitEnum,
  WorkoutAlert_AlertMetricEnum,
  WorkoutGoal_TimeGoal_TimeUnitType,
  type CustomWorkout,
  type SingleGoalWorkout,
  type SpeedAlert_SpeedBound,
  type WorkoutAlert,
} from "@dotworkout/codec";
import {
  capabilitiesFor,
  fromWorkoutGoal,
  findSport,
  formatDistance,
  showsPace,
  steps,
  totalDistance,
  type Distance,
  type Duration,
  type StepView,
} from "@dotworkout/domain";
import { goalNames, targetNames } from "./vocabulary.js";
import type { Activity } from "./workout.js";

/**
 * Text the model reads. Shared by the stdio and HTTP servers, which used to
 * carry a copy each and had started to drift.
 */

/**
 * What the model needs to know about a sport beyond its goals and targets,
 * said in create_workout's terms. The matrix's own notes are written for the
 * composer and name proto fields, so they stay out of what the model reads.
 */
const NOTES: Record<string, string> = {
  SWIMMING:
    'Only swimming has send-offs: a distance goal with "sendOff": "2:00". There is no stroke field: put the stroke in label.',
};

export function describeActivity(activity: Activity): string {
  const sport = findSport(activity);
  const places = sport?.locations ?? ["outdoor"];
  // A sport stored in one place only is described as it is there.
  const main = capabilitiesFor(activity, places[0] ?? "outdoor");
  const indoor = capabilitiesFor(activity, "indoor");
  const hasDistance = [...main.goals, ...(places.includes("indoor") ? indoor.goals : [])].some(
    (goal) => goal.startsWith("DISTANCE"),
  );

  const lines = [
    activity +
      (main.enumerated ? "" : " (never checked on a device: anything allowed, with a warning)"),
    `  where:   ${places.length > 1 ? "outdoor (the default) or indoor" : `${places[0]} only${activity === "SWIMMING" ? " (a pool swim is stored as outdoor)" : ""}, so leave location out`}` +
      (hasDistance && sport !== undefined
        ? ` · a bare distance number is in ${sport.defaultUnit}`
        : ""),
    `  goals:   ${goalNames(main.goals)}`,
    `  targets: ${targetNames(main.alerts, activity)}`,
  ];

  const differsIndoors =
    places.length > 1 &&
    (indoor.goals.join() !== main.goals.join() || indoor.alerts.join() !== main.alerts.join());
  if (differsIndoors) {
    lines.push(
      `  indoor:  goals ${goalNames(indoor.goals)} · targets ${targetNames(indoor.alerts, activity)}`,
    );
  }
  if (main.unverifiedAlerts.length > 0) {
    lines.push(
      `  targets, unverified (allowed, will warn): ${targetNames(main.unverifiedAlerts, activity)}`,
    );
  }
  const note = NOTES[activity];
  if (note !== undefined) lines.push(`  note:    ${note}`);
  return lines.join("\n");
}

/**
 * One line per step, then the total: what inspect_workout reports. A repeated
 * block is shown once under "repeat N×", and each step's target after a "·".
 */
export function describeWorkout(custom: CustomWorkout, fallbackTitle: string): string {
  const activity = CustomWorkout_ActivityType[custom.activityType];
  const paced = activity !== undefined && showsPace(activity);
  // Paces read in the workout's own unit: miles if its distances are imperial.
  const perMile = steps(custom).some(
    (step) =>
      (step.goal.kind === "distance" || step.goal.kind === "distanceTime") &&
      ["mi", "yd", "ft"].includes(step.goal.distance.unit),
  );
  const lines = [
    `${custom.displayName === undefined || custom.displayName === "" ? fallbackTitle : custom.displayName} — ${activity ?? "unknown activity"}`,
  ];

  let block: number | undefined;
  for (const step of steps(custom)) {
    let indent = "  ";
    let kind: string = step.position.kind;
    if (step.position.kind === "block") {
      if (step.position.blockIndex !== block && step.repetitions > 1) {
        lines.push(`  repeat ${step.repetitions}×`);
      }
      block = step.position.blockIndex;
      if (step.repetitions > 1) indent = "    ";
      kind = step.position.purpose === "unspecified" ? "step" : step.position.purpose;
    }
    const label = step.label === undefined || step.label === "" ? "" : `  ${step.label}`;
    const alert = step.alert === undefined ? "" : ` · ${describeAlert(step.alert, paced, perMile)}`;
    lines.push(`${indent}${kind.padEnd(9)} ${goalOf(step)}${label}${alert}`);
  }

  const total = totalsOf(custom).line;
  if (total !== "") lines.push(`total ${total}`);
  return lines.join("\n");
}

/**
 * A workout with one goal and no steps, the kind the Workout app makes from
 * "Open", "Calories", "Time" or "Distance": its sport, where, and the goal.
 */
export function describeSingleGoal(workout: SingleGoalWorkout, title: string): string {
  const activity = CustomWorkout_ActivityType[workout.activityType] ?? "unknown activity";
  const indoor = workout.locationType === CustomWorkout_LocationType.INDOOR ? " indoors" : "";
  let goal = "open";
  if (workout.goal !== undefined) {
    const spec = fromWorkoutGoal(workout.goal);
    switch (spec.kind) {
      case "distance":
        goal = formatDistance(spec.distance);
        break;
      case "time":
        goal = clock(spec.duration);
        break;
      case "energy":
        goal = `${Math.round(spec.kilocalories)} kcal`;
        break;
      case "distanceTime":
        goal = `${formatDistance(spec.distance)} on ${clock(spec.duration)}`;
        break;
      default:
        goal = "open";
    }
  }
  return `${title} — ${activity}${indoor}\n  one goal: ${goal} (a single-goal workout, with no steps)`;
}

/** Every duration as a clock, "0:45", "4:00" or "1:30:00", so a list reads alike. */
export function clock(duration: Duration): string {
  const factor = duration.unit === "h" ? 3600 : duration.unit === "min" ? 60 : 1;
  const total = Math.round(duration.value * factor);
  const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function goalOf(step: StepView): string {
  switch (step.goal.kind) {
    case "distance":
      return formatDistance(step.goal.distance);
    case "time":
      return clock(step.goal.duration);
    case "distanceTime":
      return `${formatDistance(step.goal.distance)} on ${clock(step.goal.duration)}`;
    default:
      return step.goal.kind;
  }
}

/** "heart rate zone 4", "pace 4:40–4:30/km", "power 250 W (average)"… */
export function describeAlert(alert: WorkoutAlert, paced: boolean, perMile = false): string {
  const average =
    alert.alertMetric === WorkoutAlert_AlertMetricEnum.AVERAGE ||
    alert.alertMetric === WorkoutAlert_AlertMetricEnum.POWER_AVERAGE
      ? " (average)"
      : "";
  const range = (from: string, to: string) => (from === to ? from : `${from}–${to}`);

  const hr = alert.heartRateRangeAlert;
  if (hr?.heartRateZone !== undefined) return `heart rate zone ${hr.heartRateZone.zone}`;
  if (hr?.heartRateRange !== undefined) {
    const { lowerBound, upperBound } = hr.heartRateRange;
    return `heart rate ${range(String(lowerBound?.value), String(upperBound?.value))} bpm`;
  }

  const speed = alert.speedAlert;
  if (speed !== undefined) {
    const lower = speed.speedRangeAlert?.lowerBound ?? speed.speedTarget;
    const upper = speed.speedRangeAlert?.upperBound ?? speed.speedTarget;
    const [a, b] = [metersPerSecond(lower), metersPerSecond(upper)];
    if (a === undefined || b === undefined) return `a speed target in units this does not read`;
    return paced
      ? // Faster first, the way runners write a band: 5:00–5:30/km.
        `pace ${range(pace(Math.max(a, b), perMile), pace(Math.min(a, b), perMile))}/${perMile ? "mi" : "km"}${average}`
      : `speed ${range(kmh(a), kmh(b))} km/h${average}`;
  }

  const cadence = alert.cadenceAlert;
  if (cadence !== undefined) {
    const lower = cadence.cadenceRangeAlert?.lowerBound ?? cadence.cadenceTarget;
    const upper = cadence.cadenceRangeAlert?.upperBound ?? cadence.cadenceTarget;
    return `cadence ${range(String(lower?.cadence), String(upper?.cadence))}/min`;
  }

  const power = alert.powerAlert;
  if (power !== undefined) {
    const lower = power.powerRangeAlert?.lowerBound ?? power.powerTarget;
    const upper = power.powerRangeAlert?.upperBound ?? power.powerTarget;
    return `power ${range(String(lower?.power), String(upper?.power))} W${average}`;
  }

  return "an alert of a kind this does not read";
}

/** Metres per second, or undefined for a unit the composer never writes. */
function metersPerSecond(bound: SpeedAlert_SpeedBound | undefined): number | undefined {
  const speed = bound?.speed;
  const per = bound?.timeUnit;
  if (speed === undefined || speed.unit !== SpeedAlert_Speed_SpeedUnitEnum.METERS_PER_SECOND) {
    return undefined;
  }
  if (per === undefined) return speed.speed;
  if (per.unit !== WorkoutGoal_TimeGoal_TimeUnitType.SECONDS || per.value <= 0) return undefined;
  return speed.speed / per.value;
}

/** Minutes and seconds per km or mile: the slower the pace, the smaller the speed. */
function pace(metersPerSecond: number, perMile: boolean): string {
  const seconds = Math.round((perMile ? 1609.344 : 1000) / metersPerSecond);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function kmh(metersPerSecond: number): string {
  return String(Math.round(metersPerSecond * 3.6 * 10) / 10);
}

/**
 * A sport measured in kilometres reads its metres as kilometres too: 31.6 km,
 * not "31600 m", and 6.4 km rather than "6 km + 400 m". Swims stay in metres.
 */
function distances(custom: CustomWorkout): string {
  const byUnit = totalDistance(custom).total.byUnit;
  const activity = CustomWorkout_ActivityType[custom.activityType];
  const inKm = activity !== undefined && findSport(activity)?.defaultUnit === "km";
  if (!inKm) return byUnit.map(formatDistance).join(" + ");

  let km = 0;
  const rest: Distance[] = [];
  for (const distance of byUnit) {
    if (distance.unit === "km") km += distance.value;
    else if (distance.unit === "m") km += distance.value / 1000;
    else rest.push(distance);
  }
  const metric: Distance[] =
    km === 0
      ? []
      : km < 1
        ? [{ value: Math.round(km * 1000), unit: "m" }]
        : [{ value: Math.round(km * 100) / 100, unit: "km" }];
  return [...rest, ...metric].map(formatDistance).join(" + ");
}

/** Seconds of the steps that have a time, and whether every step has one. */
function timed(custom: CustomWorkout): { seconds: number; every: boolean } {
  let seconds = 0;
  let every = true;
  for (const step of steps(custom)) {
    const goal = step.goal;
    if (goal.kind === "time" || goal.kind === "distanceTime") {
      seconds += toSeconds(goal.duration) * step.repetitions;
    } else {
      every = false;
    }
  }
  return { seconds, every };
}

const toSeconds = (duration: Duration) =>
  duration.value * (duration.unit === "h" ? 3600 : duration.unit === "min" ? 60 : 1);

export interface Totals {
  /** "6.4 km", "5 mi + 6 km", or "" for a session with no distances. */
  readonly distance: string;
  /** The timed steps added up, as a clock, or "" when none has a time. */
  readonly time: string;
  /** "13:40", "31.6 km" or "6.4 km + 25:00 of timed steps". */
  readonly line: string;
}

export function totalsOf(custom: CustomWorkout): Totals {
  const distance = distances(custom);
  const { seconds, every } = timed(custom);
  const time = seconds === 0 ? "" : clock({ value: seconds, unit: "s" });
  const line =
    time === ""
      ? distance
      : distance === "" && every
        ? time
        : distance === ""
          ? `${time} of timed steps`
          : `${distance} + ${time} of timed steps`;
  return { distance, time, line };
}

/** Kept for callers that only want the distance. */
export function totalOf(custom: CustomWorkout): string {
  return distances(custom);
}

export function bullets(lines: readonly string[]): string {
  return lines.map((line) => `  ${line}`).join("\n");
}
