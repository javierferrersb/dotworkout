<img src="packages/pwa/public/icon-192.png" width="96" alt="" />

# Dot Workout

[![CI](https://github.com/javierferrersb/dotworkout/actions/workflows/ci.yml/badge.svg)](https://github.com/javierferrersb/dotworkout/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@dotworkout/mcp?label=%40dotworkout%2Fmcp)](https://www.npmjs.com/package/@dotworkout/mcp)
[![dotworkout MCP server on Glama](https://glama.ai/mcp/servers/javierferrersb/dotworkout/badges/score.svg)](https://glama.ai/mcp/servers/javierferrersb/dotworkout)

Build custom Apple Watch workouts by describing them to Claude or ChatGPT:
intervals, repeats, and heart rate, pace, power or cadence targets, saved
straight to your Watch.

<p align="center">
  <a href="docs/demo/demo.mp4"><img src="docs/demo/demo.gif" width="300" alt="On an iPhone: asking Claude for a Norwegian 4×4 with dotworkout, tapping Open the workout, and adding it to the Apple Watch from Fitness" /></a>
</p>

<p align="center"><a href="https://youtu.be/GenM_ACaK68">Watch the demo on YouTube</a></p>

## Connect it

- **Claude:** add it from the [connector directory](https://claude.ai/directory/connectors/dotworkout).
- **ChatGPT:** install the [Dot Workout plugin](https://chatgpt.com/plugins/plugin_asdk_app_6b0f44ceefa08191945d7630c06b2a52).
- **Any other MCP client:** add this address as a remote connector. No account
  needed.

  ```
  https://mcp.javierferrersb.dev/mcp
  ```

- **Claude Code**, or to run it on your machine:

  ```bash
  claude mcp add -s user dotworkout -- npx -y @dotworkout/mcp
  ```

## Ask for a workout

> Make me a Norwegian 4×4: four minutes in zone 4, three minute jogs between.
> Use dotworkout.

> 8×50 on 1:00, then 4×100 on 2:00. Use dotworkout.

Ending with "use dotworkout" makes the assistant use the tools. It covers all 14
activities the Workout app offers custom workouts for, from running and swimming
to HIIT and yoga.

## Get it onto your Watch

The assistant replies with a link. Open it on your iPhone and tap **Save the
workout**: it goes to the Fitness app, which syncs it to your Watch under
Workout → Custom. The workout travels inside the link, so nothing is uploaded or
stored.

Run locally, it can also write the `.workout` file to a path you give it and
print a QR code for your phone.

## Or build one by hand

<https://workout.javierferrersb.dev> is a free builder in the browser, with the
same rules, built for the keyboard on a computer and for taps on a phone. It's
also where the assistant's links open. Details in
[`packages/pwa/README.md`](packages/pwa/README.md).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/builder-dark.png" />
  <img src="docs/builder-light.png" alt="The workout builder showing Thursday intervals, an outdoor run of 7.4 km in five steps: a 2 km warm up, 8 × 400 m with 1:30 rest in zone 4, a 3:00 rest, 6 × 200 m with 1:00 rest at 4:10 per km, and a 1 km cool down, under a strip drawing the session's shape." />
</picture>

## How it works

Apple's `.workout` format is undocumented binary, and each sport accepts
different goals and alerts. A model can't write it from memory, so the server
gives it the answers:

| Tool                | Does                                                      |
| ------------------- | --------------------------------------------------------- |
| `list_activities`   | Every activity with the goals and alerts it supports      |
| `describe_activity` | One activity in detail, including unverified combinations |
| `validate_workout`  | Check a workout and say exactly what is wrong             |
| `create_workout`    | Build a `.workout` file                                   |
| `inspect_workout`   | Decode an existing workout and describe it                |

The format was worked out from 20 real exports, which decode with no unknown
fields and re-encode byte for byte ([`spec/FORMAT.md`](spec/FORMAT.md)). The
activity rules were read off a real device
([`constraints/compatibility.json`](constraints/compatibility.json)).

## Limits

- It can't read your workout history or change workouts already on the Watch.
- Pool length is set on the Watch when a swim starts, not in the workout.

## More

- [CONTRIBUTING.md](CONTRIBUTING.md): the TypeScript libraries, tests, releases,
  and how the format is verified.
- [`packages/mcp/README.md`](packages/mcp/README.md): every tool, client quirks,
  and hosting your own copy.
- [Privacy policy](https://workout.javierferrersb.dev/privacy) ·
  [Terms of use](https://workout.javierferrersb.dev/terms)

## Credits

The protobuf schema started from
[changeforan/DotnetWorkoutKit](https://github.com/changeforan/DotnetWorkoutKit)
(MIT). The corrections are listed in `spec/FORMAT.md` §8. Not affiliated with
Apple.

## Licence

MIT. See [LICENSE](LICENSE).
