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
 * The SDK checks a tool's arguments before the handler runs, and writes each
 * problem's place as the raw path: `blocks.0.alert.zone`. Precheck counts from
 * one, as people do: `block 1`. Seeing both in one conversation, a model has
 * to work out that blocks.0 is block 1. This wraps a schema so its own errors
 * name the place the same way, `block 1 alert.zone: …`, and leaves its JSON
 * Schema and parsed value exactly as they were.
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

export function withPlaces<S extends Standard>(schema: S): S {
  const standard = schema["~standard"];
  const validate = async (value: unknown) => {
    const result = await standard.validate(value);
    if (result.issues === undefined) return result;
    return {
      issues: result.issues.flatMap((issue) =>
        explain(issue, []).map(({ path, message }) => {
          const place = placeOf(path);
          return { message: place === "" ? message : `${place}: ${message}` };
        }),
      ),
    };
  };
  // Chained to the original rather than copied, so the SDK still finds a zod
  // schema to turn into JSON Schema; only validation is replaced.
  const wrapped = Object.create(schema) as S;
  Object.defineProperty(wrapped, "~standard", { value: { ...standard, validate } });
  return wrapped;
}
