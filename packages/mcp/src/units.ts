import {
  paceToMetersPerSecond,
  parseDistance,
  parseDuration,
  type Distance,
  type DistanceUnit,
  type Duration,
} from "@dotworkout/domain";

/**
 * How the MCP reads the strings a model writes, on top of the library's
 * parsers. Two jobs: refuse what is ambiguous rather than guess, and accept the
 * spellings people actually use ("5k", "1h30m", "4:30 min/km") rather than
 * send the model round again for them.
 */

const NUMBER = String.raw`\d+(?:[.,]\d+)?`;

/** "1,5" is one and a half; "1,500" is fifteen hundred. */
function decimal(text: string): string {
  return text.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/(\d),(\d)/g, "$1.$2");
}

const COMPOUND = new RegExp(
  String.raw`^(?:(${NUMBER})\s*(?:h|hr|hrs|hours?))?\s*` +
    String.raw`(?:(${NUMBER})\s*(?:m|min|mins|minutes?))?\s*` +
    String.raw`(?:(${NUMBER})\s*(?:s|sec|secs|seconds?))?$`,
  "i",
);

/**
 * A duration, from "4:00", ":20", "90s", "10min", "1h30m" or "1h 30min".
 *
 * A bare "m" is refused: the library reads "200m" as 200 minutes, and a model
 * writing a recovery as "200m" means a 200 metre jog. Guessing either way
 * builds a workout that is badly wrong, so it asks instead.
 */
export function readDuration(text: string): Duration {
  const trimmed = decimal(text.trim());
  const bareM = /^(\d+(?:\.\d+)?)\s*m$/i.exec(trimmed);
  if (bareM !== null) {
    throw new Error(
      `"${text}" could be metres or minutes. Write "${bareM[1]}min" for minutes; a distance is { "distance": "${bareM[1]}m" }.`,
    );
  }

  if (/^(open|none|until recovered)$/i.test(trimmed)) {
    throw new Error(`"${text}" is not a time. A recovery the wearer ends is { "open": true }.`);
  }

  const hourMinutes = /^(\d+)\s*h\s*(\d{1,2})$/i.exec(trimmed);
  if (hourMinutes !== null) {
    return parseDuration(`${Number(hourMinutes[1]) * 3600 + Number(hourMinutes[2]) * 60}s`);
  }

  const parts = COMPOUND.exec(trimmed);
  if (parts !== null && parts.slice(1).filter((part) => part !== undefined).length >= 2) {
    const [h, m, s] = parts.slice(1).map((part) => Number(part ?? 0));
    return parseDuration(`${h! * 3600 + m! * 60 + s!}s`);
  }
  return parseDuration(trimmed);
}

const RACES: Record<string, string> = {
  marathon: "42.195km",
  "half marathon": "21.0975km",
  "half-marathon": "21.0975km",
};

/** A distance, from "400m", "1.2 km", "5k", "1,5 km" or "half marathon". */
export function readDistance(text: string, defaultUnit: DistanceUnit): Distance {
  const trimmed = decimal(text.trim());
  const race = RACES[trimmed.toLowerCase().replace(/^an?\s+/, "")];
  if (race !== undefined) return parseDistance(race, defaultUnit);
  const k = /^(\d+(?:\.\d+)?)\s*k$/i.exec(trimmed);
  return parseDistance(k === null ? trimmed : `${k[1]}km`, defaultUnit);
}

/** "4:30/km", "7:15/mi", "4:30 min/km", "7:15 per mile". m:ss only. */
export const PACE =
  /^\s*(\d{1,2}):([0-5]\d)\s*(?:min(?:utes?)?)?\s*(?:\/|per)\s*(km|k|kms|kilomet(?:re|er)s?|mi|miles?)\s*$/i;

/** Slower than this is standing still; faster is a world record several times over. */
const PACE_LIMITS = { fastest: 90, slowest: 30 * 60 }; // seconds per km

/**
 * A pace as metres per second. Runners think in minutes per kilometre and the
 * file stores metres per second, and asking a model to do that division is
 * asking for a target that is quietly wrong.
 */
export function readPace(text: string): number {
  const match = PACE.exec(text);
  if (match === null) {
    // A bare "5/km" would otherwise reach the library as 5 seconds, not 5
    // minutes, and build a 200 m/s target without a word.
    throw new Error(
      `Cannot read "${text}" as a pace. Write minutes:seconds, like "4:30/km" or "7:15/mi".`,
    );
  }
  const unit = match[3]!.toLowerCase().startsWith("m") ? "mi" : "km";
  const speed = paceToMetersPerSecond(`${match[1]}:${match[2]}`, unit);
  const perKm = 1000 / speed;
  if (!Number.isFinite(perKm) || perKm < PACE_LIMITS.fastest || perKm > PACE_LIMITS.slowest) {
    throw new Error(
      `"${text}" is not a pace anyone runs or walks; use between 1:30/km and 30:00/km.`,
    );
  }
  return speed;
}
