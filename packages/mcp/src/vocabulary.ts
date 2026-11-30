import { alertShapeFor, showsPace } from "@dotworkout/domain";

/**
 * The compatibility matrix speaks in proto names (DISTANCE_TIME, SPEED…), but
 * the model writes create_workout's fields (sendOff, pace…). Everything the
 * model reads about what a sport supports goes through here, so it never has
 * to guess that DISTANCE_TIME means a sendOff or SPEED means a pace.
 */

const GOAL_NAMES: Record<string, string> = {
  DISTANCE: "distance",
  DISTANCE_TIME: "distance + sendOff",
  TIME: "time",
  OPEN: "open",
};

export function goalName(goal: string): string {
  return GOAL_NAMES[goal] ?? goal.toLowerCase();
}

export function goalNames(goals: readonly string[]): string {
  return goals.map(goalName).join(", ");
}

/** The alert kinds a metric allows on this sport, in the schema's names. */
export function kindsFor(metric: string, activity: string): string[] {
  const styles = alertShapeFor(metric as Parameters<typeof alertShapeFor>[0]).styles;
  const has = (style: string) => (styles as readonly string[]).includes(style);
  switch (metric) {
    case "HEART_RATE":
      return [
        ...(has("ZONE") ? ["heartRateZone"] : []),
        ...(has("RANGE") || has("VALUE") ? ["heartRateRange"] : []),
      ];
    case "SPEED":
      return showsPace(activity) ? ["pace", "paceRange"] : ["kmh", "kmhRange"];
    case "CADENCE":
      return ["cadence", "cadenceRange"];
    case "POWER":
      return ["power", "powerRange"];
    default:
      return [metric.toLowerCase()];
  }
}

export function targetNames(metrics: readonly string[], activity: string): string {
  if (metrics.length === 0) return "none";
  return metrics.flatMap((metric) => kindsFor(metric, activity)).join(", ");
}

/** Which matrix metric an alert kind is checked against. */
export const METRIC_OF: Record<string, string> = {
  heartRateZone: "HEART_RATE",
  heartRateRange: "HEART_RATE",
  cadence: "CADENCE",
  cadenceRange: "CADENCE",
  power: "POWER",
  powerRange: "POWER",
  pace: "SPEED",
  paceRange: "SPEED",
  kmh: "SPEED",
  kmhRange: "SPEED",
};
