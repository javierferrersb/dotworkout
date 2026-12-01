import { McpServer, type CacheHint } from "@modelcontextprotocol/server";
import { z } from "zod";
import { WorkoutBinarySchema, decode, findUnknownFields } from "@dotworkout/codec";
import { readWorkoutLink, steps, workoutLink } from "@dotworkout/domain";
import { attachment, fileNameFor } from "./attach.js";
import {
  bullets,
  describeActivity,
  describeSingleGoal,
  describeWorkout,
  totalsOf,
} from "./describe.js";
import { problems, unchecked } from "./places.js";
import { precheck } from "./precheck.js";
import { SKILL_URI, skillCatalog, skillPrompt } from "./skill.js";
import { VERSION } from "./version.js";
import {
  ACTIVITIES,
  TOP_ALIASES,
  buildWorkout,
  tidyText,
  unknownKeys,
  workoutSchema,
  workoutShape,
  type WorkoutSpec,
} from "./workout.js";

/**
 * One definition of the server, served two ways.
 *
 * Over stdio it runs on the caller's own machine, so it can write the file
 * where they ask and draw a QR code in their terminal. Over HTTP the disk is
 * not theirs, so the link is the whole deliverable. Everything else — tools,
 * skill, prompt, instructions — is the same, and lives here once.
 *
 * The parts that need Node are passed in rather than imported, so the Workers
 * bundle never pulls in `node:fs`.
 */
export interface LocalAccess {
  /**
   * Writes the file and returns the absolute path it went to. Given a folder,
   * writes `fileName` inside it.
   */
  write(path: string, bytes: Uint8Array, fileName: string): string;
  read(path: string): Uint8Array;
  /** Strict structural validation; heavier than the matrix check, so local only. */
  validate(bytes: Uint8Array): { errors: string[]; warnings: string[] };
  /** A terminal QR code for the link, or undefined when the link is too long. */
  qr(link: string): string | undefined;
}

export interface ServerOptions {
  /** Where the composer is served, e.g. https://workout.javierferrersb.dev */
  readonly site: string;
  /** Present when running on the caller's machine. */
  readonly local?: LocalAccess;
}

/** Nothing here changes between deploys often enough to refetch within the hour. */
const STATIC: CacheHint = { ttlMs: 60 * 60 * 1000, cacheScope: "public" };

/**
 * Hosted tools only read and compute. Directories (ChatGPT's in particular) want every hint spelled
 * out, and Claude's reads the listing name from annotations.title, so each tool repeats its title there.
 */
const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/** Past this many characters a link is worth a word of warning to copy it whole. */
const LONG_LINK = 4000;

/** Past this a link is too long to trust a model to copy, so nothing is built. */
const MAX_LINK = 16000;

/** What the link shows as in a chat: opening it leads to a “Save the workout” button. */
const LINK_TEXT = "Open the workout";

/**
 * What the model must do with the link, said where it reads it. Models like to
 * tidy a long URL into "here's your workout" with no link at all, or shorten
 * it; either way the workout is gone, because the link is the workout. A bare
 * URL is several lines of noise in a chat, so the result hands over a markdown
 * link ready to paste: copying it whole is easier than retyping the URL. The
 * server can't tell what language the chat is in, so the model may put the two
 * or three words of link text into the user's language; only the URL is fixed.
 */
const LINK_RULE = `Give the user the markdown link below on its own line, so it shows as a short “${LINK_TEXT}” link. Write the link text in the language you are speaking with the user (in Spanish, “Abrir el entrenamiento”), but copy the URL in the parentheses exactly as it is: never shorten, retype or leave it out, because the workout is in the link. Opening it on their iPhone shows the workout with a “Save the workout” button; once saved, the Fitness app on the iPhone sends it to the Workout app on the Watch.`;

/**
 * The workout name rides in the link's `n=`, and encodeURIComponent leaves
 * parentheses alone: an unbalanced `)` would end the markdown link early.
 * Percent-encoding them keeps the URL the same to a browser.
 */
const markdownLink = (link: string) =>
  `[${LINK_TEXT}](${link.replace(/\(/g, "%28").replace(/\)/g, "%29")})`;

export const INSTRUCTIONS = `dotworkout builds custom workouts for the Apple Watch Workout app (.workout files): warm ups, cool downs, repeats (of one step or several), rests by time, distance or open, swim send-offs, and heart rate, pace, power or cadence targets.

Work in this order: list_activities or describe_activity to see what the sport supports, validate_workout to check the plan, then create_workout. Never guess support: a power target on a swim, or a distance goal on an indoor bike, makes a file the Watch rejects.

create_workout returns a link that carries the whole workout, as a ready-made markdown link: [${LINK_TEXT}](https://…). Always give the user that markdown link on its own line, with the full link inside it exactly as returned: opening it on their iPhone is how the workout reaches the Watch. Write the link text in the user's language; never shorten the URL, retype it, or try to turn it into a file yourself.

For worked examples (Norwegian 4×4, swim pyramids, tempo runs, FTP intervals, HIIT…) and the units each field takes, read the skill at ${SKILL_URI} or get the plan_workout prompt.`;

const ICON = (site: string) => [
  { src: `${site.replace(/\/+$/, "")}/icon-192.png`, mimeType: "image/png", sizes: ["192x192"] },
];

const createOutput = z.object({
  link: z.string().describe("the workout itself, as a link; never shorten it"),
  markdown: z
    .string()
    .describe(
      `the link as markdown, [${LINK_TEXT}](link): give this to the user, with the link text in their language and the URL unchanged`,
    ),
  fileName: z.string(),
  sizeBytes: z.number(),
  steps: z.number().describe("distinct steps, counting a repeated set once"),
  stepsWithRepeats: z.number().describe("steps as performed, every repetition counted"),
  totalDistance: z.string().optional(),
  totalTime: z
    .string()
    .optional()
    .describe("the steps that have a time, added up with their repeats, as h:mm:ss or m:ss"),
  warnings: z.array(z.string()),
  savedTo: z.string().optional().describe("where the file was written, when it was"),
});

const validateOutput = z.object({
  valid: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});

function text(body: string) {
  return { content: [{ type: "text" as const, text: body }] };
}

function failure(body: string) {
  return { ...text(body), isError: true };
}

function validationText(errors: readonly string[], warnings: readonly string[]): string {
  const parts = [
    errors.length > 0 ? "Invalid." : warnings.length > 0 ? "Valid, with warnings." : "Valid.",
  ];
  if (errors.length > 0) parts.push(`Errors:\n${bullets(errors)}`);
  if (warnings.length > 0) parts.push(`Warnings:\n${bullets(warnings)}`);
  return parts.join("\n\n");
}

/** Matrix errors first, then a build; locally, the strict validator on the file as well. */
function check(spec: WorkoutSpec, local: LocalAccess | undefined) {
  const { errors, warnings } = precheck(spec);
  const result = { errors: [...errors], warnings: [...warnings] };
  if (errors.length > 0) return result;

  try {
    // Building is cheap and catches what the matrix cannot see, like "0:00/km",
    // so validate_workout never passes a plan create_workout would refuse.
    const bytes = buildWorkout(spec).toBytes({ skipValidation: true });
    // The link carries the file as base64, a third larger. Past this a model
    // cannot be trusted to copy it into a reply, and the workout is lost.
    const linkLength = Math.ceil((bytes.length * 4) / 3);
    if (linkLength > MAX_LINK) {
      result.errors.push(
        `This workout is too big for a link a chat can carry (about ${linkLength.toLocaleString("en")} characters; the limit is ${MAX_LINK.toLocaleString("en")}). Split it into two workouts, or use fewer steps and shorter labels.`,
      );
      return result;
    }
    if (local === undefined) return result;
    const strict = local.validate(bytes);
    result.errors.push(...strict.errors);
    for (const warning of strict.warnings) {
      if (!result.warnings.includes(warning)) result.warnings.push(warning);
    }
  } catch (error) {
    result.errors.push((error as Error).message);
  }
  return result;
}

type LinkRead =
  | { kind: "ok"; binary: ReturnType<typeof decode>; title: string }
  | { kind: "damaged" }
  | { kind: "none" };

/**
 * The workout in a link as a person pasted it. Links arrive wrapped across
 * lines by a mail client, with the # percent-encoded by a share sheet, or
 * with text around them; the link as given is tried first, then repaired.
 */
function readLink(source: string): LinkRead {
  let repaired = source.replace(/%23w=/gi, "#w=");
  // Rejoin a fragment a mail client broke across lines, one break at a time.
  for (let joined = ""; joined !== repaired;) {
    joined = repaired;
    repaired = repaired.replace(/(#w=[A-Za-z0-9_-]+)\s+(?=[A-Za-z0-9_-]{8})/, "$1");
  }
  let found = false;
  for (const candidate of repaired === source ? [source] : [source, repaired]) {
    const at = candidate.indexOf("#");
    const inbound = readWorkoutLink(at === -1 ? candidate : candidate.slice(at));
    if (inbound === undefined) continue;
    found = true;
    try {
      return {
        kind: "ok",
        binary: decode(inbound.bytes, { allowUnknownFields: true }),
        title: inbound.title,
      };
    } catch {
      // Damaged as given; the repaired copy may still read.
    }
  }
  return found ? { kind: "damaged" } : { kind: "none" };
}

export async function buildServer(options: ServerOptions): Promise<McpServer> {
  const { site, local } = options;

  const server = new McpServer(
    {
      name: "dotworkout",
      title: "dotworkout",
      version: VERSION,
      description: "Build custom Apple Watch workouts and get them onto the phone.",
      websiteUrl: site,
      icons: ICON(site),
    },
    {
      instructions: INSTRUCTIONS,
      cacheHints: {
        "server/discover": STATIC,
        "tools/list": STATIC,
        "prompts/list": STATIC,
        "resources/list": STATIC,
        "resources/templates/list": STATIC,
      },
    },
  );

  server.registerTool(
    "list_activities",
    {
      title: "List activities",
      description:
        "Every activity that can be built, with the goals and alerts each one supports indoors and out. Read this before building a workout: support differs per activity and guessing produces files the Watch rejects.",
      annotations: { title: "List activities", ...READ_ONLY },
    },
    async () => text(ACTIVITIES.map(describeActivity).join("\n\n")),
  );

  server.registerTool(
    "describe_activity",
    {
      title: "Describe an activity",
      description:
        "Goals, alerts and caveats for one activity, from the compatibility matrix read off a real device.",
      inputSchema: z.object({ activity: z.enum(ACTIVITIES) }),
      annotations: { title: "Describe an activity", ...READ_ONLY },
    },
    async ({ activity }) => text(describeActivity(activity)),
  );

  server.registerTool(
    "validate_workout",
    {
      title: "Validate a workout",
      description:
        "Check a workout against what the activity supports, without building it. Returns every error and warning, each naming the step it is about. Unverified combinations warn rather than fail.",
      inputSchema: unchecked(workoutSchema),
      outputSchema: validateOutput,
      annotations: { title: "Validate a workout", ...READ_ONLY },
    },
    async (raw) => {
      // Parsed here rather than by the SDK, so a schema problem is one more
      // line in the same verdict, and valid: false, like any other.
      const parsed = workoutSchema.safeParse(raw);
      if (!parsed.success) {
        const errors = problems(parsed.error.issues);
        return {
          ...text(validationText(errors, [])),
          structuredContent: { valid: false, errors, warnings: [] },
        };
      }
      const spec = parsed.data;
      const { errors, warnings } = check(spec, local);
      return {
        ...text(validationText(errors, warnings)),
        structuredContent: { valid: errors.length === 0, errors, warnings },
      };
    },
  );

  const createInput = z.strictObject(
    {
      ...workoutShape,
      ...(local === undefined
        ? {
            attachFile: z
              .boolean()
              .optional()
              .describe(
                "also return the file itself, for clients that render an attachment. Off by default: a client that cannot render one rejects the whole reply rather than ignoring it, and then nothing comes back at all.",
              ),
          }
        : {
            outputPath: z
              .string()
              .optional()
              .describe(
                "also write the file here: a folder such as ~/Desktop, or a full path such as ~/Desktop/4x4.workout. Use ~ or an absolute path; a relative one is relative to wherever the client started this server",
              ),
          }),
    },
    { error: unknownKeys("the workout", TOP_ALIASES) },
  );

  server.registerTool(
    "create_workout",
    {
      title: "Create a workout",
      description:
        local === undefined
          ? "Build a workout and return a link that opens it on the user's iPhone, ready to save into the Fitness app, which sends it to the Watch. Always give the user the markdown link it returns, with the full URL inside. Check list_activities first for what the activity supports."
          : "Build a workout and return a link (and a QR code) that opens it on the user's iPhone, ready to save into the Fitness app, which sends it to the Watch; give outputPath to also write the .workout file. Always give the user the markdown link it returns, with the full URL inside. Check list_activities first for what the activity supports.",
      inputSchema: unchecked(createInput),
      outputSchema: createOutput,
      annotations:
        local === undefined
          ? { title: "Create a workout", ...READ_ONLY }
          : // Writing to outputPath replaces whatever file is already there.
            {
              title: "Create a workout",
              readOnlyHint: false,
              destructiveHint: true,
              idempotentHint: true,
              openWorldHint: false,
            },
    },
    async (raw) => {
      const parsed = createInput.safeParse(raw);
      if (!parsed.success) return failure(`Not built:\n${bullets(problems(parsed.error.issues))}`);
      const { attachFile, outputPath, ...spec } = parsed.data as typeof parsed.data & {
        attachFile?: boolean;
        outputPath?: string;
      };

      const { errors, warnings } = check(spec, local);
      if (errors.length > 0) return failure(`Not built:\n${bullets(errors)}`);

      let bytes;
      try {
        bytes = buildWorkout(spec).toBytes({ skipValidation: true });
      } catch (error) {
        return failure(`Not built: ${(error as Error).message}`);
      }

      // A file that could not be written still leaves a good workout: the
      // link carries it, so say what went wrong and hand the link over anyway.
      let savedTo: string | undefined;
      let writeError: string | undefined;
      if (outputPath !== undefined && local !== undefined) {
        try {
          savedTo = local.write(outputPath, bytes, fileNameFor(tidyText(spec.name) ?? "workout"));
        } catch (error) {
          writeError = `Could not write ${outputPath}: ${(error as Error).message}. The link below still has the whole workout.`;
        }
      }

      const custom = decode(bytes).customWorkout;
      const views = custom === undefined ? [] : steps(custom);
      const stepCount = views.length;
      // "1 step" for 8 × 50 m reads as if the repeats were lost.
      const performed = views.reduce((sum, view) => sum + view.repetitions, 0);
      const totals = custom === undefined ? { distance: "", time: "", line: "" } : totalsOf(custom);
      const name = tidyText(spec.name);
      const link = workoutLink(bytes, {
        origin: site,
        ...(name === undefined ? {} : { title: name }),
      });
      const fileName = fileNameFor(name ?? "workout");

      const counted =
        `${stepCount} ${stepCount === 1 ? "step" : "steps"}` +
        (performed === stepCount ? "" : ` (${performed} with the repeats)`);
      const lines = [
        `Built ${name === undefined ? "the workout" : `"${name}"`}: ${counted}` +
          (totals.line === "" ? "" : `, total ${totals.line}`) +
          ` (${fileName}, ${bytes.length} bytes).`,
      ];
      if (savedTo !== undefined) lines.push(`Wrote ${savedTo}.`);
      const allWarnings = writeError === undefined ? [...warnings] : [writeError, ...warnings];
      if (allWarnings.length > 0) lines.push(`Warnings:\n${bullets(allWarnings)}`);
      lines.push(LINK_RULE);
      // A long workout makes a long link, and the longer it is the likelier a
      // model is to drop a character copying it.
      if (link.length > LONG_LINK) {
        lines.push(
          `This link is ${link.length.toLocaleString("en")} characters, longer than most: copy every character of it.`,
        );
      }
      lines.push(markdownLink(link));

      if (local !== undefined) {
        const qr = local.qr(link);
        lines.push(
          qr === undefined
            ? "The link is too long for a QR code a phone can read, so open the link on the iPhone instead."
            : `Or scan this with the iPhone camera:\n\n${qr}`,
        );
      }

      const structuredContent = {
        link,
        markdown: markdownLink(link),
        fileName,
        sizeBytes: bytes.length,
        steps: stepCount,
        stepsWithRepeats: performed,
        ...(totals.distance === "" ? {} : { totalDistance: totals.distance }),
        ...(totals.time === "" ? {} : { totalTime: totals.time }),
        warnings: allWarnings,
        ...(savedTo === undefined ? {} : { savedTo }),
      };

      const content: ({ type: "text"; text: string } | ReturnType<typeof attachment>)[] = [
        { type: "text", text: lines.join("\n\n") },
      ];
      // The attachment is off unless asked for. A client that does not render
      // embedded resources does not skip the block — it fails the whole reply
      // against its own schema, and the caller gets an error rather than a
      // workout. Sending it by default trades a working link for that.
      if (attachFile === true) content.push(attachment(bytes, name ?? "workout", link));

      return { content, structuredContent };
    },
  );

  server.registerTool(
    "inspect_workout",
    {
      title: "Inspect a workout",
      description:
        local === undefined
          ? "Decode a dotworkout link and describe the workout inside it, step by step. Takes the link create_workout returned, or one shared from the composer."
          : "Decode a workout and describe it, step by step. Takes a dotworkout link, or the path to a .workout file.",
      inputSchema: z.object({
        source: z
          .string()
          .describe(
            local === undefined
              ? "a dotworkout URL, or just its #w=… fragment"
              : "a dotworkout URL (or its #w=… fragment), or a path to a .workout file",
          )
          .optional(),
        // The 0.5 names. Clients keep a tools/list for up to an hour (see
        // STATIC), so the old names keep working for a release.
        link: z.string().optional().describe("deprecated: use source"),
        ...(local === undefined
          ? {}
          : { path: z.string().optional().describe("deprecated: use source") }),
      }),
      annotations: { title: "Inspect a workout", ...READ_ONLY },
    },
    async (input) => {
      const { link, path } = input as typeof input & { path?: string };
      const source = input.source ?? link ?? path;
      if (source === undefined) {
        return failure(
          local === undefined
            ? "Give source: a dotworkout link, or its #w=… part."
            : "Give source: a dotworkout link, or the path to a .workout file.",
        );
      }
      let title = "Workout";
      let binary;
      // Only what a link looks like from its start, or its #w= fragment: a
      // file can be called "Run #2.workout".
      const trimmed = source.trim();
      const isLink =
        /^https?:/i.test(trimmed) || /^#?w=/.test(trimmed) || /(#|%23)w=/i.test(source);

      if (isLink || local === undefined) {
        const read = readLink(source);
        if (read.kind === "none") {
          return failure("That is not a dotworkout link: there is no workout in it.");
        }
        if (read.kind === "damaged") {
          return failure(
            "The workout in this link is cut off or damaged, so it cannot be read. Copy the whole link again, every character after #w=.",
          );
        }
        binary = read.binary;
        title = read.title;
      } else {
        let bytes: Uint8Array;
        try {
          bytes = local.read(source);
        } catch (error) {
          return failure(`Could not read ${source}: ${(error as Error).message}`);
        }
        try {
          binary = decode(bytes, { allowUnknownFields: true });
        } catch (error) {
          return failure(
            `${source} is not a .workout file: it does not decode as one (${(error as Error).message}).`,
          );
        }
      }

      // A file from a newer watchOS can carry fields this schema has never
      // seen. Describe what is known and list the rest, rather than refusing
      // the whole file the way a plain decode() would.
      const unknown = findUnknownFields(WorkoutBinarySchema, binary);
      const note =
        unknown.length === 0
          ? ""
          : `\n\nFields this schema does not model: ${unknown.length}\n` +
            bullets(unknown.map((f) => `${f.path} field ${f.fieldNumber} (${f.wireTypeName})`));

      const custom = binary.customWorkout;
      if (custom === undefined) {
        const single = binary.singleGoalWorkout;
        return text(
          (single === undefined
            ? `${title}: a workout with no steps and no goal this can read.`
            : describeSingleGoal(single, title)) + note,
        );
      }
      return text(describeWorkout(custom, title) + note);
    },
  );

  server.registerPrompt(
    "plan_workout",
    {
      title: "Plan a workout",
      description:
        "Everything needed to turn a training idea into a workout on the Watch: the workflow, the rules per sport, and worked examples. For clients that do not load skills.",
      argsSchema: z.object({
        request: z
          .string()
          .optional()
          .describe('what to build, e.g. "a Norwegian 4×4 on the bike"'),
      }),
    },
    async ({ request }) => ({
      messages: [
        { role: "user" as const, content: { type: "text" as const, text: skillPrompt(request) } },
      ],
    }),
  );

  (await skillCatalog()).attach(server);
  return server;
}
