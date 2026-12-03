# Contributing to Dot Workout

How the code is laid out, how to run the tests, how releases go out, and how the
`.workout` format is verified. For using Dot Workout, see the [README](README.md).

## Using the libraries directly

The server and the app sit on two TypeScript packages you can use on their own.

| Package                | What it does                                                           |
| ---------------------- | ---------------------------------------------------------------------- |
| `@dotworkout/mcp`      | The MCP server.                                                        |
| `@dotworkout/pwa`      | The browser app. Runs entirely on the client. Not published.           |
| `@dotworkout/domain`   | Builds and validates workouts. Uses the codec.                         |
| `@dotworkout/codec`    | Decodes and encodes the binary format. Nothing else.                   |
| `@dotworkout/notation` | Parses sets written as text, like `8x50 on 1:00 Build`. Not published. |

```bash
npm install @dotworkout/domain
```

That pulls in the codec. Install `@dotworkout/codec` on its own if all you want
is to read and write files.

### Writing a workout

```ts
import { swim } from "@dotworkout/domain";

const bytes = swim("Thursday threshold")
  .warmup(400)
  .repeat(8)
  .of(50)
  .rest(30)
  .label("Build")
  .repeat(4)
  .of(100)
  .on("2:00")
  .cooldown(200)
  .toBytes();
```

`.on("2:00")` is the `DISTANCE_TIME` goal: leave every two minutes no matter how
fast you finish. Most swim sets are written this way. Only swimming offers it.

### Reading and editing one

```ts
import { decode, encode } from "@dotworkout/codec";
import { editStepAt, totalDistance } from "@dotworkout/domain";

const workout = decode(bytes);
const totals = totalDistance(workout.customWorkout!);

const edited = editStepAt(
  workout,
  "custom_workout.interval_blocks[0].interval_steps[0].workout_step",
  (step) => {
    step.displayName = "Build (fins)";
  },
);

encode(edited);
```

Everything you did not touch comes back byte for byte.

## Commands

```bash
npm test
```

Builds the packages and runs the suite on Node's test runner. Also:

- `npm run build` — TypeScript only.
- `npm run generate` — regenerate the protobuf bindings from `proto/` and the
  compatibility data from `constraints/compatibility.json`. Both outputs are
  checked in, so a normal build needs neither protoc nor the buf CLI.
- `npm run check` — regenerate, then build and test.

## Releasing

The Worker at `mcp.javierferrersb.dev` deploys itself from `main` once the tests
pass. The npm package goes out in three steps:

1. In a PR, run `npm version <x.y.z> --workspace @dotworkout/mcp --no-git-tag-version`
   and set `VERSION` in `packages/mcp/src/version.ts` and both `version` fields
   in `packages/mcp/server.json` to match (a test checks they agree). Merge it.
2. Tag the merge commit and push the tag:

   ```bash
   git switch main && git pull
   git tag mcp-v0.7.0
   git push origin mcp-v0.7.0
   ```

   CI runs the tests on the tagged commit, then stages `@dotworkout/mcp` on npm
   with trusted publishing (no npm token is stored). A staged version is not
   live yet.

3. Approve it on npmjs.com (the package's staged versions, with two-factor), or
   from a terminal with `npm stage list @dotworkout/mcp` and
   `npm stage approve <stage-id>`. `npm stage download <stage-id>` fetches the
   tarball to look at first, and `npm stage reject <stage-id>` drops it.

4. Once it is live on npm, list the new version in the
   [MCP Registry](https://registry.modelcontextprotocol.io). The registry checks
   the npm package's `mcpName`, so npm has to come first:

   ```bash
   cd packages/mcp
   mcp-publisher login github
   mcp-publisher publish
   ```

   `brew install mcp-publisher` installs the CLI; `mcp-publisher validate`
   checks `server.json` without publishing.

The job refuses a tag that is not on `main`, one that does not match the package
version, a version already on npm, and an `@dotworkout/*` dependency pinned to a
version npm does not have yet. Run `node scripts/check-release.mjs mcp-v0.7.0`
to see the same checks locally.

`@dotworkout/codec` and `@dotworkout/domain` are still published by hand, before
the `mcp` release that needs them.

## The conformance suite

For each of the 20 files in `testdata/`, three assertions:

1. `decode(bytes)` matches the paired `.json`
2. `encode(decode(bytes))` is byte-identical to the input
3. decoding produces zero unknown fields

The third one is the point. Protobuf keeps fields it does not recognise and
writes them back out, so nine of these files round-trip perfectly against a
schema that is missing fields. Byte-identical output is not evidence of a
correct schema. Checking for unknown fields is — and the check walks the whole
tree, since `SpeedAlert.speed_target` sits four levels down.

`packages/codec/test/unknown-fields.test.ts` is the control. It breaks the schema
at runtime in six of the ten ways the upstream schema was actually broken, and
checks that assertion 3 catches each one. Without that, a passing assertion 3
only proves the schema agrees with itself.

## Where the rules live

| Kind of rule                             | Lives in                           |
| ---------------------------------------- | ---------------------------------- |
| Wire structure                           | `proto/`, as protovalidate options |
| Which goals and alerts each sport allows | `constraints/compatibility.json`   |
| Everything else                          | `spec/FORMAT.md`                   |

The compatibility matrix is read at build time into
`packages/domain/src/generated/compatibility-data.ts`. It is never restated in
TypeScript or in prose. A test recomputes the source file's SHA-256 and fails if
the JSON changed without regenerating.

Entries carry a confidence level. Confirmed ones are enforced: a power alert on
a swim is an error. Unverified ones warn and are still allowed, because the
matrix came off one device on one day, and a combination nobody tested is not a
combination known to be illegal. Being too permissive costs you a file the Watch
declines to import; being too strict costs you a workout you cannot create at
all. `validateWorkout(msg, { downgradeToWarning })` takes a list of issue codes,
so you never have to edit the library when the matrix is wrong.

## What the libraries do not do

- **Convert units.** 100 m written as miles is 0.06 mi, which is 96.6 m.
  Conversion loses data, so authored units are kept as they are. `toMeters()`
  exists for display and is never written back.
- **Count laps.** Pool length is chosen on the Watch when the workout starts and
  is not in the file.
- **Assume a container.** `decode()` branches on field 10 (`SingleGoalWorkout`)
  against field 11 (`CustomWorkout`) and fails with a clear message on anything
  else. Pacer and swim-bike-run workouts probably use further fields; when one
  turns up, the error asks for a corpus file.

## Still unknown

`spec/FORMAT.md` §9 lists what has not been verified. The two that would change
this library most:

- **Pacer and swim-bike-run containers.** Structure unknown. The decoder fails
  loudly rather than guess.
- **`PowerAlert.PowerBound.unit`.** Only ever seen as `1`, assumed to be watts.

Every question settled so far was settled by exporting another `.workout` from
the phone and adding it to `testdata/`.
