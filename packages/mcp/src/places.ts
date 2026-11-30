/** The part of the Standard Schema interface this touches. */
interface Issue {
  readonly message: string;
  readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[];
  /** Zod's: one list of issues per branch of a union that matched none. */
  readonly code?: string;
  readonly expected?: string;
  readonly errors?: readonly (readonly Issue[])[];
}
interface Standard {
  readonly "~standard": {
    validate(
      value: unknown,
    ): { issues?: readonly Issue[] } | Promise<{ issues?: readonly Issue[] }>;
  };
}

/**
 * Schema errors in the words precheck uses.
 *
 * A raw path names a place as `blocks.0.alert.zone`; precheck counts from one,
 * as people do: `block 1`. Seeing both in one conversation, a model has to work
 * out that blocks.0 is block 1, so schema errors are written the same way:
 * `block 1 alert.zone: …`.
 */
export function placeOf(path: readonly PropertyKey[]): string {
  const places: string[] = [];
  const fields: string[] = [];
  for (let at = 0; at < path.length; at++) {
    const key = path[at];
    const next = path[at + 1];
    if ((key === "blocks" || key === "steps") && typeof next === "number") {
      places.push(`${key === "blocks" ? "block" : "step"} ${next + 1}`);
      at++;
    } else if ((key === "warmup" || key === "cooldown") && at === 0) {
      places.push(key);
    } else if (typeof key === "number") {
      fields.push(`item ${key + 1}`);
    } else {
      fields.push(String(key));
    }
  }
  return [...places, ...(fields.length === 0 ? [] : [fields.join(".")])].join(" ");
}

const keyOf = (segment: PropertyKey | { readonly key: PropertyKey }): PropertyKey =>
  typeof segment === "object" && segment !== null ? segment.key : segment;

/**
 * A union that matched no branch says only "Invalid input". A rest is a time
 * or a step: when it is an object, the step branch is the one that was meant,
 * so its own problems ("has no field foo") are the ones worth reporting.
 */
function explain(issue: Issue, prefix: PropertyKey[]): { path: PropertyKey[]; message: string }[] {
  const path = [...prefix, ...(issue.path ?? []).map(keyOf)];
  if (issue.code === "invalid_union" && issue.errors !== undefined && issue.errors.length > 0) {
    // The branches that failed on the value's own type were not meant.
    const meant = issue.errors.filter(
      (branch) =>
        !(
          branch.length === 1 &&
          branch[0]!.code === "invalid_type" &&
          (branch[0]!.path ?? []).length === 0
        ),
    );
    if (meant.length === 1) return meant[0]!.flatMap((inner) => explain(inner, path));
  }
  return [{ path, message: issue.message }];
}

/**
 * Every problem in a failed parse, one line each, in precheck's words:
 * "block 1 alert.zone: Too big: expected number to be <=5".
 */
export function problems(issues: readonly Issue[]): string[] {
  return issues.flatMap((issue) =>
    explain(issue, []).map(({ path, message }) => {
      const place = placeOf(path);
      return place === "" ? message : `${place}: ${message}`;
    }),
  );
}

/**
 * The schema as the SDK sees it, minus its checking: every input reaches the
 * handler, which parses it with the same schema and reports schema problems in
 * the same list as everything else. Left to the SDK, they came back on one
 * line behind its own prefix, joined with commas that ran into the messages'
 * own. Chained to the original rather than copied, so the SDK still finds a
 * zod schema to publish as JSON Schema.
 */
export function unchecked<S extends Standard>(schema: S): S {
  const standard = schema["~standard"];
  const wrapped = Object.create(schema) as S;
  Object.defineProperty(wrapped, "~standard", {
    value: { ...standard, validate: (value: unknown) => ({ value }) },
  });
  return wrapped;
}
