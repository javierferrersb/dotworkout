import { z } from "zod";
import {
  SPORTS,
  findSport,
  custom,
  speedToMetersPerSecond,
  type AlertSpec,
  type GoalSpec,
  type StepExtras,
  type StepInput,
  type WorkoutBuilder,
} from "@dotworkout/domain";
import { readDistance, readDuration, readPace } from "./units.js";

/** Every sport WorkoutKit accepts, straight from the library catalogue. */
const NAMES = SPORTS.map((sport) => sport.name);
export const ACTIVITIES = [NAMES[0]!, ...NAMES.slice(1)] as [string, ...string[]];

export type Activity = string;

// Checked in precheck rather than here, so a bad pace comes back naming its
// step, alongside every other problem, instead of as a bare schema error.
const pace = z.string().describe('time per km or mile, e.g. "4:30/km", "7:15/mi"');

// Either end of a range may come first: the server puts them in order, because
// the Watch refuses a range whose lower bound is above its upper one.
const ANY_ORDER = "the other end; order does not matter";

// Named, so the JSON Schema states it once in $defs and refers to it from the
// five places a target can go, rather than spelling it out five times over.
const alert = z
  .discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("heartRateZone"), zone: z.number().int().min(1).max(5) }),
    z.strictObject({
      kind: z.literal("heartRateRange"),
      from: z
        .number()
        .describe("beats per minute, e.g. 140; for a % of max heart rate, work out the beats"),
      to: z.number().describe(ANY_ORDER),
    }),
    z.strictObject({
      kind: z.literal("cadence"),
      perMinute: z.number().describe("steps per minute running, revolutions per minute cycling"),
    }),
    z.strictObject({
      kind: z.literal("cadenceRange"),
      from: z.number(),
      to: z.number().describe(ANY_ORDER),
    }),
    z.strictObject({
      kind: z.literal("power"),
      watts: z.number().describe("watts; for a % of FTP, work out the watts from the rider's FTP"),
    }),
    z.strictObject({
      kind: z.literal("powerRange"),
      from: z.number().describe("watts; for a % of FTP, work out the watts"),
      to: z.number().describe(ANY_ORDER),
    }),
    z.strictObject({ kind: z.literal("pace"), pace: pace }),
    z.strictObject({
      kind: z.literal("paceRange"),
      from: pace.describe('one end of the band, e.g. "4:40/km"'),
      to: pace.describe('the other end, e.g. "4:20/km"; order does not matter'),
    }),
    z.strictObject({ kind: z.literal("kmh"), kmh: z.number().describe("speed in km/h, e.g. 30") }),
    z.strictObject({
      kind: z.literal("kmhRange"),
      from: z.number(),
      to: z.number().describe(ANY_ORDER),
    }),
  ])
  .meta({ id: "Target" });

export type AlertInput = z.infer<typeof alert>;

/** The alert as the library takes it: paces and km/h become metres per second. */
export function toAlertSpec(input: AlertInput): AlertSpec {
  const ordered = (a: number, b: number) => ({ from: Math.min(a, b), to: Math.max(a, b) });
  switch (input.kind) {
    case "pace":
      return { kind: "speed", metersPerSecond: readPace(input.pace) };
    case "paceRange": {
      const [a, b] = [readPace(input.from), readPace(input.to)];
      return { kind: "speedRange", slower: Math.min(a, b), faster: Math.max(a, b) };
    }
    case "kmh":
      return { kind: "speed", metersPerSecond: speedToMetersPerSecond(input.kmh) };
    case "kmhRange": {
      const [a, b] = [speedToMetersPerSecond(input.from), speedToMetersPerSecond(input.to)];
      return { kind: "speedRange", slower: Math.min(a, b), faster: Math.max(a, b) };
    }
    case "heartRateRange":
    case "cadenceRange":
    case "powerRange":
      return { kind: input.kind, ...ordered(input.from, input.to) };
    default:
      return input;
  }
}

const distance = z
  .string()
  .describe(
    'with a unit, e.g. "400m", "1.2 km", "5k", "0.5mi"; a bare number is in the sport\'s default unit, km for running, cycling, walking and hiking, metres otherwise',
  )
  .meta({ id: "Distance" });

const duration = z
  .string()
  .describe('e.g. "1:00", "90s", "10min", "1:30:00", "1h30min"; "m" alone is refused, write "min"')
  .meta({ id: "Duration" });

/** What a model writes for these fields when it guesses, and what it means. */
const ALIASES: Record<string, string> = {
  reps: "repeat",
  repetitions: "repeat",
  sets: "repeat",
  times: "repeat",
  recovery: "rest",
  target: "alert",
  goal: "work",
  description: "label",
  notes: "label",
  name: "label",
  sendoff: "sendOff",
  send_off: "sendOff",
};

/** An unknown field named, and the right one when it is a known slip. */
/** What a model writes at the top level when it guesses. */
export const TOP_ALIASES: Record<string, string> = {
  title: "name",
  description: "name",
  sport: "activity",
  type: "activity",
  workoutType: "activity",
  steps: "blocks",
  intervals: "blocks",
  sets: "blocks",
  warmUp: "warmup",
  coolDown: "cooldown",
  environment: "location",
};

export function unknownKeys(where: string, aliases: Record<string, string> = ALIASES) {
  return (issue: { code?: string; keys?: string[] }) => {
    if (issue.code !== "unrecognized_keys" || issue.keys === undefined) return undefined;
    return issue.keys
      .map((key) => {
        const meant = aliases[key] ?? aliases[key.toLowerCase()];
        return meant === undefined
          ? `${where} has no field "${key}"`
          : `${where} has no field "${key}"; use ${meant}`;
      })
      .join("; ");
  };
}

/**
 * Far past any real session, and well short of a link no one could copy: a
 * 20,000-block request used to validate, and would have built a link of
 * megabytes.
 */
const MAX_BLOCKS = 100;
const MAX_STEPS = 20;

const GOAL_HINT = '{ "distance": "400m" }, { "time": "4:00" } or { "open": true }';

/** The goal fields every step has; exactly one is set. */
const goal = {
  distance: distance.optional(),
  time: duration.optional(),
  open: z.literal(true).optional().describe("no goal; the wearer ends the step"),
};

function oneGoal(value: { distance?: string; time?: string; open?: true }, ctx: z.RefinementCtx) {
  const set = (["distance", "time", "open"] as const).filter((key) => value[key] !== undefined);
  if (set.length === 1) return;
  ctx.addIssue({
    code: "custom",
    message:
      set.length === 0
        ? `needs a goal: ${GOAL_HINT}`
        : `has ${set.join(" and ")}; give exactly one goal: ${GOAL_HINT}`,
  });
}

const label = z
  .string()
  .max(120)
  .describe("free text shown on the Watch, a few words; this is where stroke goes")
  .meta({ id: "Label" });
const sendOff = z
  .string()
  .describe('swimming only, on a distance: leave every "2:00" however fast you finish')
  .meta({ id: "SendOff" });

/** One step of a repeat, a rest, or a warm up or cool down. */
const work = z
  .strictObject(goal, {
    error: unknownKeys("work (only its goal: alert, label and rest go on the block)"),
  })
  .superRefine(oneGoal)
  .describe(`the step each repetition does: ${GOAL_HINT}`);

const restStep = z
  .strictObject(
    { ...goal, alert: alert.optional(), label: label.optional() },
    { error: unknownKeys("a rest step") },
  )
  .superRefine(oneGoal);

const rest = z
  .union([duration, restStep], {
    error:
      'rest is a time as a string, like ":30" or "2:00", or a step like { "distance": "200m" } or { "open": true }',
  })
  .describe(
    'recovery after each repetition: a time like ":30" or "2:00", or a step such as { "distance": "200m", "label": "jog" }, { "open": true } or { "time": "1:00", "alert": { "kind": "heartRateZone", "zone": 2 } }',
  );

const step = z
  .strictObject(
    {
      ...goal,
      alert: alert.optional(),
      label: label.optional(),
      sendOff: sendOff.optional(),
      recovery: z.boolean().optional().describe("true for a recovery step; work otherwise"),
    },
    { error: unknownKeys("a step") },
  )
  .superRefine(oneGoal)
  .meta({ id: "Step" });

const edgeStep = z
  .strictObject(
    { ...goal, alert: alert.optional(), label: label.optional(), sendOff: sendOff.optional() },
    { error: unknownKeys("a warm up or cool down (one step: put repeats in blocks)") },
  )
  .superRefine(oneGoal);

const block = z
  .strictObject(
    {
      repeat: z
        .number()
        .int()
        .min(1)
        .max(999)
        .default(1)
        .describe("how many times; 1 for a single step"),
      work: work.optional(),
      sendOff: sendOff.optional(),
      rest: rest.optional(),
      label: label.optional(),
      alert: alert.optional().describe("the target for the work step"),
      steps: z
        .array(step)
        .min(1)
        .max(MAX_STEPS)
        .optional()
        .describe(
          "instead of work, several steps repeated together in order, e.g. 1 km at threshold then 1 km easy",
        ),
    },
    { error: unknownKeys("a block") },
  )
  .superRefine((value, ctx) => {
    if (value.steps === undefined) {
      if (value.work === undefined) {
        ctx.addIssue({
          code: "custom",
          message: "needs work (one step to repeat) or steps (several steps repeated together)",
        });
      }
      return;
    }
    const extra = (["work", "sendOff", "rest", "label", "alert"] as const).filter(
      (key) => value[key] !== undefined,
    );
    if (extra.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: `has steps and also ${extra.join(", ")}: with steps, put each step's goal, target, label and send-off on the step, and add rests as steps with "recovery": true`,
      });
    }
  });

export const workoutShape = {
  activity: z
    .enum(ACTIVITIES, {
      error: "activity is one of the names list_activities gives, in capitals, e.g. RUNNING",
    })
    .describe("call list_activities for what each one supports"),
  location: z
    .enum(["outdoor", "indoor"])
    .optional()
    .describe("indoor changes what a sport offers: a stationary bike has no speed or distance"),
  name: z
    .string()
    .max(120)
    .optional()
    .describe(
      'shown in the Workout app and on the link, e.g. "Norwegian 4×4"; always give one, short enough for the Watch',
    ),
  warmup: edgeStep.optional(),
  blocks: z
    .array(block, {
      error: (issue) =>
        issue.input === undefined
          ? "is missing: every workout needs blocks, a list with at least one block"
          : 'is a list of blocks, like [{ "repeat": 4, "work": { "time": "4:00" } }]',
    })
    .min(1, { error: "is empty: give at least one block" })
    .max(MAX_BLOCKS, { error: `has more than ${MAX_BLOCKS} blocks; split it into two workouts` }),
  cooldown: edgeStep.optional(),
};

export const workoutSchema = z.strictObject(workoutShape, {
  error: unknownKeys("the workout", TOP_ALIASES),
});

export type WorkoutSpec = z.infer<typeof workoutSchema>;

type Goal = { distance?: string; time?: string; open?: true };

/** One step of the plan, wherever it came from in the spec. */
export interface PlanStep {
  /** Where it is, for messages: "warmup", "block 2", "block 2 rest", "block 3 step 1". */
  readonly where: string;
  readonly purpose: "work" | "recovery";
  readonly goal: Goal;
  readonly sendOff?: string;
  readonly alert?: AlertInput;
  readonly label?: string;
}

export interface Plan {
  readonly name?: string;
  readonly warmup?: PlanStep;
  readonly blocks: readonly {
    readonly where: string;
    readonly repeat: number;
    readonly steps: readonly PlanStep[];
  }[];
  readonly cooldown?: PlanStep;
}

/** A name or label with its stray whitespace gone, or nothing if it was blank. */
export function tidyText(text: string | undefined): string | undefined {
  const tidy = text?.replace(/\s+/g, " ").trim();
  return tidy === undefined || tidy === "" ? undefined : tidy;
}

function planStep(
  where: string,
  purpose: "work" | "recovery",
  value: Goal & { alert?: AlertInput; label?: string; sendOff?: string },
): PlanStep {
  const goal: Goal =
    value.distance !== undefined
      ? { distance: value.distance }
      : value.time !== undefined
        ? { time: value.time }
        : { open: true };
  const text = tidyText(value.label);
  return {
    where,
    purpose,
    goal,
    ...(value.sendOff === undefined ? {} : { sendOff: value.sendOff }),
    ...(value.alert === undefined ? {} : { alert: value.alert }),
    ...(text === undefined ? {} : { label: text }),
  };
}

/**
 * The spec as an ordered list of steps. A block written as work + rest and one
 * written as steps come out the same shape, so the checks and the build each
 * walk one structure rather than two.
 */
export function planOf(spec: WorkoutSpec): Plan {
  const name = tidyText(spec.name);
  const blocks = spec.blocks.map((entry, at) => {
    const where = `block ${at + 1}`;
    if (entry.steps !== undefined) {
      return {
        where,
        repeat: entry.repeat,
        steps: entry.steps.map((item, index) =>
          planStep(
            `${where} step ${index + 1}`,
            item.recovery === true ? "recovery" : "work",
            item,
          ),
        ),
      };
    }
    const steps = [
      planStep(where, "work", {
        ...(entry.work ?? { open: true }),
        ...(entry.alert === undefined ? {} : { alert: entry.alert }),
        ...(entry.label === undefined ? {} : { label: entry.label }),
        ...(entry.sendOff === undefined ? {} : { sendOff: entry.sendOff }),
      }),
    ];
    if (entry.rest !== undefined) {
      steps.push(
        planStep(
          `${where} rest`,
          "recovery",
          typeof entry.rest === "string" ? { time: entry.rest } : entry.rest,
        ),
      );
    }
    return { where, repeat: entry.repeat, steps };
  });
  return {
    ...(name === undefined ? {} : { name }),
    ...(spec.warmup === undefined ? {} : { warmup: planStep("warmup", "work", spec.warmup) }),
    blocks,
    ...(spec.cooldown === undefined
      ? {}
      : { cooldown: planStep("cooldown", "work", spec.cooldown) }),
  };
}

/** The goal as the library stores it. Throws on what precheck would have refused. */
export function goalOf(step: PlanStep, defaultUnit: "m" | "km"): GoalSpec {
  if (step.goal.time !== undefined) return { kind: "time", duration: readDuration(step.goal.time) };
  if (step.goal.distance === undefined) return { kind: "open" };
  const distance = readDistance(step.goal.distance, defaultUnit);
  return step.sendOff === undefined
    ? { kind: "distance", distance }
    : { kind: "distanceTime", distance, duration: readDuration(step.sendOff) };
}

/**
 * Where the workout is stored. A sport offered in one place only takes that
 * place whatever was asked: a HIIT session or a pool swim "indoors" changes
 * nothing about what the sport offers, so it is not worth refusing.
 */
export function locationFor(
  spec: Pick<WorkoutSpec, "activity" | "location">,
): "outdoor" | "indoor" {
  const offered = findSport(spec.activity)?.locations ?? ["outdoor"];
  const asked = spec.location ?? offered[0] ?? "outdoor";
  return offered.includes(asked) ? asked : (offered[0] ?? "outdoor");
}

export function buildWorkout(spec: WorkoutSpec): WorkoutBuilder {
  const sport = findSport(spec.activity);
  if (sport === undefined) throw new Error(`Unknown activity ${spec.activity}`);
  const plan = planOf(spec);
  const unit = sport.defaultUnit === "km" ? "km" : "m";

  const builder: WorkoutBuilder = custom(sport.type, plan.name, {
    defaultUnit: sport.defaultUnit,
    location: locationFor(spec),
  });

  const draft = (step: PlanStep) => ({
    goal: goalOf(step, unit),
    ...(step.label === undefined ? {} : { label: step.label }),
    ...(step.alert === undefined ? {} : { alert: toAlertSpec(step.alert) }),
  });

  // The warm up and cool down go in already read, so the MCP's readings of
  // "5k" or "1h30m" are what get stored, not the library's.
  const edge = (step: PlanStep): [StepInput, StepExtras] => {
    const { goal, ...extras } = draft(step);
    switch (goal.kind) {
      case "time":
        return [{ time: goal.duration }, extras];
      case "distance":
        return [goal.distance, extras];
      case "distanceTime":
        return [goal.distance, { ...extras, sendOff: goal.duration }];
      default:
        return [{ open: true }, extras];
    }
  };

  if (plan.warmup !== undefined) builder.warmup(...edge(plan.warmup));
  for (const entry of plan.blocks) {
    builder.addBlock({
      iterations: entry.repeat,
      steps: entry.steps.map((step) => ({ purpose: step.purpose, step: draft(step) })),
    });
  }
  if (plan.cooldown !== undefined) builder.cooldown(...edge(plan.cooldown));
  return builder;
}
