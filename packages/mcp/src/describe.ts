import {
  CustomWorkout_ActivityType,
  SpeedAlert_Speed_SpeedUnitEnum,
  WorkoutAlert_AlertMetricEnum,
  WorkoutGoal_TimeGoal_TimeUnitType,
  type CustomWorkout,
  type SpeedAlert_SpeedBound,
  type WorkoutAlert,
} from "@dotworkout/codec";
import {
  alertShapeFor,
  capabilitiesFor,
  formatDistance,
  formatDuration,
  showsPace,
  steps,
  totalDistance,
  type StepView,
} from "@dotworkout/domain";
import type { Activity } from "./workout.js";

/**
 * Text the model reads. Shared by the stdio and HTTP servers, which used to
 * carry a copy each and had started to drift.
 */

export function describeActivity(activity: Activity): string {
  const outdoor = capabilitiesFor(activity, "outdoor");
  const indoor = capabilitiesFor(activity, "indoor");

  const lines = [
    activity + (outdoor.enumerated ? "" : " (never enumerated: anything allowed, with a warning)"),
    `  goals:  ${outdoor.goals.join(", ")}`,
    `  alerts: ${outdoor.alerts.length === 0 ? "none" : outdoor.alerts.join(", ")}`,
  ];

  const differsIndoors =
    indoor.goals.join() !== outdoor.goals.join() || indoor.alerts.join() !== outdoor.alerts.join();
  if (differsIndoors) {
    lines.push(`  indoors: goals ${indoor.goals.join(", ")} · alerts ${indoor.alerts.join(", ")}`);
  }
  if (outdoor.unverifiedAlerts.length > 0) {
    lines.push(`  alerts, unverified (allowed, will warn): ${outdoor.unverifiedAlerts.join(", ")}`);
  }
  if (outdoor.advisory !== undefined) lines.push(`  note:   ${outdoor.advisory}`);

  for (const metric of outdoor.alerts) {
    const shape = alertShapeFor(metric);
    const readings = shape.readings ? " · current or average" : "";
    lines.push(`    ${metric}: ${shape.styles.join(" | ")}${readings}`);
  }
  return lines.join("\n");
}

/**
 * One line per step, then the total: what inspect_workout reports. A repeated
 * block is shown once under "repeat N×", and each step's target after a "·".
 */
export function describeWorkout(custom: CustomWorkout, fallbackTitle: string): string {
  const activity = CustomWorkout_ActivityType[custom.activityType];
  const paced = activity !== undefined && showsPace(activity);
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
    const alert = step.alert === undefined ? "" : ` · ${describeAlert(step.alert, paced)}`;
    lines.push(`${indent}${kind.padEnd(9)} ${goalOf(step)}${label}${alert}`);
  }

  const total = totalOf(custom);
  if (total !== "") lines.push(`total ${total}`);
  return lines.join("\n");
}

function goalOf(step: StepView): string {
  switch (step.goal.kind) {
    case "distance":
      return formatDistance(step.goal.distance);
    case "time":
      return formatDuration(step.goal.duration);
    case "distanceTime":
      return `${formatDistance(step.goal.distance)} on ${formatDuration(step.goal.duration)}`;
    default:
      return step.goal.kind;
  }
}

/** "heart rate zone 4", "pace 4:40–4:30/km", "power 250 W (average)"… */
export function describeAlert(alert: WorkoutAlert, paced: boolean): string {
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
      ? `pace ${range(pace(a), pace(b))}/km${average}`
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

/** Minutes and seconds per kilometre: the slower the pace, the smaller the speed. */
function pace(metersPerSecond: number): string {
  const seconds = Math.round(1000 / metersPerSecond);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function kmh(metersPerSecond: number): string {
  return String(Math.round(metersPerSecond * 3.6 * 10) / 10);
}

/** "1.4 km", or "2 km + 1 mi" when units are mixed, or "" for a timed session. */
export function totalOf(custom: CustomWorkout): string {
  return totalDistance(custom).total.byUnit.map(formatDistance).join(" + ");
}

export function bullets(lines: readonly string[]): string {
  return lines.map((line) => `  ${line}`).join("\n");
}
