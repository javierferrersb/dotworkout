<script module lang="ts">
  import prompt from "../assets/safari/1-prompt.webp";
  import arrow from "../assets/safari/2-arrow.webp";
  import menu from "../assets/safari/3-menu.webp";
  import downloads from "../assets/safari/4-downloads.webp";
  import fitness from "../assets/safari/5-fitness.webp";
  import sport from "../assets/watch/1-sport.webp";
  import categories from "../assets/watch/2-categories.webp";
  import custom from "../assets/watch/3-custom.webp";
  import type { MessageKey } from "../i18n/messages.js";

  export type SectionId = "safari" | "watch";

  interface Screen {
    src: string;
    alt: MessageKey;
    text: MessageKey;
    /** The spot to tap, as a share of the screenshot. */
    x: number;
    y: number;
    /**
     * The height on the screen (a share, 0–1) to bring to the middle of the
     * strip. The iPhone is shown as wide as the strip allows, its frame and a
     * margin included, so it is taller than the strip: each Safari step pans
     * to the part that matters. The Watch fits as it is.
     */
    fy?: number;
  }

  interface Section {
    title: MessageKey;
    device: "phone" | "watch";
    screens: readonly Screen[];
  }

  // Real screens: Safari on an iPhone (1206 × 2622, the domain shown is the
  // live site's) and the Workout app on the Watch (396 × 484). They are in
  // English whatever the page language; the captions carry the translated
  // labels.
  const SECTIONS: Record<SectionId, Section> = {
    safari: {
      title: "guide.tab.safari",
      device: "phone",
      screens: [
        {
          src: prompt,
          alt: "guide.alt1",
          text: "guide.step1",
          x: 80,
          y: 53,
          fy: 0.49,
        },
        {
          src: arrow,
          alt: "guide.alt2",
          text: "guide.step2",
          x: 28.3,
          y: 93.4,
          fy: 0.93,
        },
        {
          src: menu,
          alt: "guide.alt3",
          text: "guide.step3",
          x: 32.6,
          y: 87.4,
          fy: 0.87,
        },
        {
          src: downloads,
          alt: "guide.alt4",
          text: "guide.step4",
          x: 32.6,
          y: 19,
          fy: 0.14,
        },
        {
          src: fitness,
          alt: "guide.alt5",
          text: "guide.step5",
          x: 50,
          y: 90.5,
          fy: 1,
        },
      ],
    },
    watch: {
      title: "guide.tab.watch",
      device: "watch",
      screens: [
        { src: sport, alt: "watch.alt1", text: "watch.step1", x: 84.6, y: 13.4 },
        { src: categories, alt: "watch.alt2", text: "watch.step2", x: 50, y: 66 },
        { src: custom, alt: "watch.alt3", text: "watch.step3", x: 50, y: 37 },
      ],
    },
  };
</script>

<script lang="ts">
  import { t } from "../i18n/locale.svelte.js";
  import { reduced } from "./motion.js";

  /**
   * The parts to walk through, in order. Safari's part only applies to Safari
   * on an iPhone or iPad; everyone ends up on the Watch.
   */
  let {
    sections,
    plain = false,
    compact = false,
    showing = 0,
  }: {
    sections: readonly SectionId[];
    /** Without its own card, for a sheet that already is one. */
    plain?: boolean;
    /**
     * One line for the current step and a dot per step, instead of the whole
     * list, for a sheet that has to fit on a phone screen.
     */
    compact?: boolean;
    /**
     * Counts the times the guide has been shown, for one that is hidden and
     * shown again rather than mounted afresh: each new count starts it over.
     */
    showing?: number;
  } = $props();

  /** How long each screen stays up while it plays by itself. */
  const DWELL = 3000;
  /** How much longer the last screen of a part stays, before the other part. */
  const LINGER = 1500;

  // Every screen of every section in one run, so the demo loops through
  // Safari and on into the Watch on the one display.
  const steps = $derived(
    sections.flatMap((id) =>
      SECTIONS[id].screens.map((screen, index) => ({ ...screen, id, index })),
    ),
  );

  // A screen whose load failed gets two more tries, a moment apart. The guide
  // is mounted, hidden, before Save is tapped so its pictures are already in
  // by then: on iOS the download that tap starts cancels loads that begin with
  // it.
  let attempts = $state<Record<string, number>>({});

  function retry(src: string) {
    const tries = attempts[src] ?? 0;
    if (tries >= 2) return;
    setTimeout(() => (attempts[src] = tries + 1), 400);
  }

  function source(src: string): string {
    const tries = attempts[src] ?? 0;
    return tries === 0 ? src : `${src}?try=${tries}`;
  }

  /** How long the device takes to zoom or pan. */
  const MOVE = 900;
  /** How long it waits zoomed out, so the next screen can be taken in whole. */
  const PAUSE = 700;

  let step = $state(0);
  // Bumped once a step has settled, so the tap animation and the countdown
  // start then, and restart even on the same step.
  let beat = $state(0);
  // With reduced motion nothing plays, so the first step starts settled and
  // zoomed in, its tap spot showing, rather than waiting for a tap.
  let settled = $state(reduced);
  // The iPhone shown whole (zoomed out) rather than across the strip.
  let whole = $state(!reduced);
  // Set for a frame to change the device's shape without animating it, when
  // the demo moves between the iPhone and the Watch.
  let snap = $state(false);
  let visible = $state(false);
  let seen = false;
  // Which way the last change went, so a Watch screen slides in from the
  // right when moving on (the loop back to the start included) and from the
  // left when going back. Nothing slides until the first change.
  let forward = $state(true);
  let moved = $state(false);
  // Someone picked a step themselves: stop playing and let them read it.
  let held = $state(reduced);
  let root: HTMLElement;
  // Bumped by every change, so a sequence still running for an older one
  // stops where it is.
  let run = 0;

  const playing = $derived(visible && !held);
  const current = $derived(steps[step]!);
  const section = $derived(SECTIONS[current.id]);
  // The strip's size, measured: the device is laid out against it in code,
  // so that zooming is one uniform scale of the whole device and nothing in
  // its frame can lag behind or jump.
  let stageW = $state(0);
  let stageH = $state(0);
  // Off until the strip has a size, so the first layout isn't animated.
  let measured = $state(false);

  $effect(() => {
    if (stageW === 0) measured = false;
    else if (!measured) void nextFrame().then(() => (measured = stageW > 0));
  });

  /** Space kept round the device inside the strip. */
  const MARGIN = 14;

  /**
   * Where the device sits and how it is built, in pixels. `w`×`h` is its
   * size before scaling, `pad` the metal edge, `rim` the black border round
   * the display and `round` the picture's corner radius; `x`, `y` and `s`
   * place and scale it in the strip.
   */
  const layout = $derived.by(() => {
    if (section.device === "watch") {
      // Apple's own render: metal about 4% of the width each side, a black
      // border about 4.5%, and corners about a third of the width.
      const k = 0.04 + 0.045;
      const h = Math.max(stageH - 24, 1);
      const w = h / ((1 - 2 * k) * (484 / 396) + 2 * k);
      const pad = w * 0.04;
      const rim = w * 0.045;
      const outer = w * 0.32;
      return { w, h, pad, rim, outer, round: outer - pad - rim, x: (stageW - w) / 2, y: 12, s: 1 };
    }
    // The Simulator's own iPhone 17 Pro frame, against the display's width:
    // a titanium band of 1.6% and a black border of 2.8% on every side, and
    // display corners of about 13.5%.
    const w = Math.max(stageW - 2 * MARGIN, 1);
    const inner = w / (1 + 2 * (0.016 + 0.028));
    const pad = inner * 0.016;
    const rim = inner * 0.028;
    const h = inner * (2622 / 1206) + 2 * (pad + rim);
    const round = inner * 0.135;
    const outer = round + rim + pad;
    if (whole) {
      // Zoomed out: the whole iPhone, as tall as the strip allows.
      const s = (stageH - 2 * MARGIN) / h;
      return { w, h, pad, rim, outer, round, x: (stageW - w * s) / 2, y: MARGIN, s };
    }
    // Across the strip, panned to the step's part of the screen, but never
    // so far that the frame and its margin leave the top or the bottom.
    const wanted = stageH / 2 - (current.fy ?? 0.5) * h;
    const lowest = Math.min(MARGIN, stageH - h - MARGIN);
    const y = Math.min(Math.max(wanted, lowest), MARGIN);
    return { w, h, pad, rim, outer, round, x: MARGIN, y, s: 1 };
  });

  const dwell = $derived(
    sections.length > 1 && steps[(step + 1) % steps.length]!.id !== current.id
      ? DWELL + LINGER
      : DWELL,
  );

  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const nextFrame = () =>
    new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));

  /**
   * Shows step `index` of the whole run, counted past the end to loop round.
   * Between Safari's steps the iPhone zooms out to show the whole screen,
   * changes, waits, and zooms in on the next part, so it is clear where the
   * next step is; only steps 2 and 3, both at the bottom, just pan. Between
   * the iPhone and the Watch the shape changes at once.
   */
  async function show(index: number) {
    const id = ++run;
    const next = (index + steps.length) % steps.length;
    const from = steps[step]!;
    const to = steps[next]!;
    const changesDevice = beat === 0 || from.id !== to.id;
    const set = () => {
      if (next !== step) {
        forward = index > step;
        moved = true;
      }
      step = next;
    };
    settled = false;

    if (reduced || SECTIONS[to.id].device === "watch") {
      if (changesDevice) snap = true;
      set();
      whole = false;
      await nextFrame();
      snap = false;
    } else if (changesDevice) {
      snap = true;
      whole = true;
      set();
      await nextFrame();
      snap = false;
      await wait(PAUSE);
      if (id !== run) return;
      whole = false;
      await wait(MOVE);
    } else if (from.index === 1 && to.index === 2) {
      // Zoomed in already, unless an earlier change was cut off mid-way.
      set();
      whole = false;
      await wait(MOVE);
    } else {
      whole = true;
      await wait(MOVE);
      if (id !== run) return;
      set();
      await wait(PAUSE);
      if (id !== run) return;
      whole = false;
      await wait(MOVE);
    }
    if (id !== run) return;
    settled = true;
    beat += 1;
  }

  function choose(index: number) {
    held = true;
    void show(index);
  }

  /** Where `id`'s first step sits in the whole run. */
  function start(id: SectionId): number {
    return steps.findIndex((candidate) => candidate.id === id);
  }

  // Shown again: back to the start, from the whole phone, playing on its
  // own. The pictures stay as they are, already loaded.
  let lastShowing: number | undefined;
  $effect(() => {
    const now = showing;
    const first = lastShowing === undefined;
    lastShowing = now;
    if (first) return;
    run += 1;
    held = reduced;
    seen = false;
    settled = reduced;
    moved = false;
    forward = true;
    beat = 0;
    snap = true;
    whole = !reduced;
    step = 0;
    void nextFrame().then(() => (snap = false));
  });

  $effect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        const now = entry !== undefined && entry.intersectionRatio >= 0.5;
        // Start from the first screen the first time it comes into view, so
        // nobody lands halfway through. Later it picks up where it was.
        if (now && !seen) {
          seen = true;
          if (!held) void show(0);
        }
        visible = now;
      },
      { threshold: [0, 0.5] },
    );
    observer.observe(root);
    return () => observer.disconnect();
  });

  $effect(() => {
    if (!playing || !settled) return;
    void beat;
    const timer = setTimeout(() => void show(step + 1), dwell);
    return () => clearTimeout(timer);
  });
</script>

<section bind:this={root} class:plain class:compact style:--dwell="{dwell}ms">
  {#if sections.length > 1}
    <div class="parts">
      {#each sections as id (id)}
        <button
          class:on={current.id === id}
          aria-current={current.id === id ? "step" : undefined}
          onclick={() => choose(start(id))}
        >
          {t(SECTIONS[id].title)}
        </button>
      {/each}
    </div>
  {:else}
    <h2>{t(section.title)}</h2>
  {/if}

  <!-- One display for every part: it is an iPhone for Safari's steps,
       panned to what each step is about, and turns into the Watch
       for the Watch's. -->
  <div class="stage" bind:clientWidth={stageW} bind:clientHeight={stageH}>
    <button
      class="device {section.device}"
      class:snap={snap || !measured}
      style:width="{layout.w}px"
      style:height="{layout.h}px"
      style:padding="{layout.pad}px"
      style:border-radius="{layout.outer}px"
      style:translate="{layout.x}px {layout.y}px"
      style:scale={layout.s}
      style:--rim="{layout.rim}px"
      style:--round="{layout.round}px"
      aria-label={t("watch.show", {
        n: (steps[(step + 1) % steps.length]?.index ?? 0) + 1,
      })}
      onclick={() => choose(step + 1)}
    >
      <span class="button one" aria-hidden="true"></span>
      <span class="button two" aria-hidden="true"></span>
      <span class="screen">
        <!-- The picture itself, inside the black border: the tap ring is
             placed on it, so it lands where the screenshot's button is. -->
        <span class="pic">
          {#each steps as screen, index (screen.src)}
            <img
              src={source(screen.src)}
              onerror={() => retry(screen.src)}
              alt={index === step ? t(screen.alt) : ""}
              aria-hidden={index !== step}
              class:off={index !== step}
              class:enter={moved && index === step}
              class:back={!forward}
              draggable="false"
            />
          {/each}
          {#key beat}
            <span
              class="tap"
              class:play={playing}
              class:away={!settled}
              style:left="{current.x}%"
              style:top="{current.y}%"
              aria-hidden="true"
            ></span>
          {/key}
        </span>
      </span>
    </button>
  </div>

  {#if compact}
    <!-- Every step's line shares one cell, so the sheet keeps the height of
         the longest and nothing below it jumps. -->
    <!-- Announced only once someone steps through it themselves: while it
         plays by itself it would read out a new line every few seconds. -->
    <div class="lines" aria-live={held ? "polite" : "off"}>
      {#each steps as screen, index (screen.src)}
        <p class="line" class:shown={index === step} aria-hidden={index !== step}>
          <span class="num">{screen.index + 1}</span>
          <span class="text">{t(screen.text)}</span>
          {#if index === step && playing && settled}
            {#key beat}
              <span class="bar" aria-hidden="true"></span>
            {/key}
          {/if}
        </p>
      {/each}
    </div>
    <div class="dots">
      {#each steps as screen, index (screen.src)}
        {#if screen.id === current.id}
          <button
            class:on={index === step}
            aria-current={index === step ? "step" : undefined}
            aria-label={t("watch.show", { n: screen.index + 1 })}
            onclick={() => choose(index)}
          ></button>
        {/if}
      {/each}
    </div>
  {:else}
    <!-- Every part's steps share one cell, so the card keeps the height of the
       longest and nothing below it jumps when the demo moves between parts. -->
    <div class="lists">
      {#each sections as id (id)}
        <ol
          class:shown={current.id === id}
          inert={current.id !== id}
          aria-hidden={current.id !== id}
        >
          {#each steps as screen, index (screen.src)}
            {#if screen.id === id}
              <li>
                <button
                  class:on={index === step}
                  aria-current={index === step ? "step" : undefined}
                  onclick={() => choose(index)}
                >
                  <span class="num">{screen.index + 1}</span>
                  <span class="text">{t(screen.text)}</span>
                  {#if index === step && playing && settled}
                    {#key beat}
                      <span class="bar" aria-hidden="true"></span>
                    {/key}
                  {/if}
                </button>
              </li>
            {/if}
          {/each}
        </ol>
      {/each}
    </div>
  {/if}
</section>

<style>
  section {
    display: grid;
    justify-items: center;
    gap: 14px;
    text-align: left;
    padding: 14px 12px 12px;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-card);
    background: var(--bg-surface);
  }

  section.plain {
    padding: 0;
    border: 0;
    background: none;
  }

  section.compact {
    --stage: 220px;
    gap: 10px;
  }

  .lines {
    display: grid;
    width: 100%;
  }

  /* Every line takes the height of the longest, so a short one is centred
     in it rather than left at the top over an empty row. */
  .line {
    grid-area: 1 / 1;
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
    padding: 8px 10px;
    overflow: hidden;
    border-radius: var(--radius-sm);
    background: var(--bg-raised);
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-primary);
    visibility: hidden;
  }

  .line.shown {
    visibility: visible;
  }

  .line .num {
    margin-top: 0;
    border-color: var(--ink);
    background: var(--ink);
    color: var(--on-ink);
  }

  .dots {
    display: flex;
    justify-content: center;
    margin-top: -4px;
  }

  /* A finger-sized target around a small dot. */
  .dots button {
    display: grid;
    place-items: center;
    width: 28px;
    height: 24px;
  }

  .dots button::after {
    content: "";
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--hairline-strong);
    transition:
      background-color 200ms ease,
      width 200ms ease;
  }

  .dots button.on::after {
    width: 18px;
    border-radius: 4px;
    background: var(--text-secondary);
  }

  h2 {
    justify-self: start;
    margin: 0 0 0 4px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .parts {
    display: flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-pill);
    background: var(--bg-raised);
  }

  .parts button {
    padding: 6px 14px;
    border-radius: var(--radius-pill);
    font-size: 13px;
    font-weight: 600;
    color: var(--text-tertiary);
    transition:
      color 200ms ease,
      background-color 200ms ease,
      box-shadow 200ms ease;
  }

  .parts button.on {
    color: var(--text-primary);
    background: var(--bg-surface);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
  }

  /* The strip the device is shown in. */
  .stage {
    position: relative;
    width: 100%;
    height: var(--stage, 240px);
    border-radius: 14px;
    background: var(--bg-raised);
    clip-path: inset(0 round 14px);
  }

  /* The device stays dark in both themes, like the real thing. Its size,
     place and frame come from `layout`; zooming only moves and scales it,
     so its frame scales as one piece. */
  .device {
    --move: 900ms cubic-bezier(0.4, 0, 0.2, 1);
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      translate var(--move),
      scale var(--move);
  }

  /* The Simulator's titanium band: dark grey, a bright highlight along its
     outer edge, and a hairline black outline. */
  .device.phone {
    background: linear-gradient(160deg, #56565b, #3e3e42 45%, #4a4a4f);
    box-shadow:
      0 0 0 1px #000,
      inset 0 0 0 1.5px #d4d4d8,
      inset 0 0 0 2.5px #7a7a7f,
      0 6px 18px rgba(0, 0, 0, 0.28);
  }

  /* Between the iPhone and the Watch the shape changes at once. */
  .device.snap,
  .device.snap * {
    transition: none !important;
  }

  /* Polished case metal, lit from the top left, like Apple's render. */
  .device.watch {
    background: linear-gradient(160deg, #8b847d, #3a3530 28%, #1d1a17 62%, #4a443e 100%);
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.18),
      inset 0 1.5px 1px rgba(255, 255, 255, 0.25),
      0 6px 18px rgba(0, 0, 0, 0.3);
  }

  /* The iPhone's side button and the Watch's crown and button. */
  .button {
    position: absolute;
    right: -3px;
    width: 4px;
    border-radius: 0 3px 3px 0;
    background: linear-gradient(90deg, #202023, #4a4a50);
  }

  .button.one {
    top: 26%;
    height: 34px;
  }

  .button.two {
    top: 46%;
    height: 0;
  }

  /* The Digital Crown, as in Apple's render: a ridged dial that stands out
     about 4.5% of the width, a third of the way down. */
  .watch .button.one {
    top: 24%;
    right: -4.5%;
    width: 4.6%;
    height: 14%;
    border-radius: 2px 5px 5px 2px;
    background:
      linear-gradient(90deg, rgba(0, 0, 0, 0.35), transparent 40%, rgba(255, 255, 255, 0.18)),
      repeating-linear-gradient(180deg, #8f877e 0 1.5px, #3b3631 1.5px 3px);
  }

  /* The side button sits almost flush; Apple's render barely shows it. */
  .watch .button.two {
    top: 50%;
    right: -1.2%;
    width: 1.4%;
    height: 22%;
    background: linear-gradient(90deg, #2a2622, #5a534c);
  }

  /* Clipped with clip-path rather than overflow and border-radius: WebKit
     lets sliding (composited) screens spill past rounded corners otherwise. */
  .screen {
    position: relative;
    display: block;
    height: 100%;
    background: #000;
    clip-path: inset(0 round calc(var(--round) + var(--rim)));
  }

  .pic {
    position: absolute;
    inset: var(--rim);
    clip-path: inset(0 round var(--round));
  }

  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    user-select: none;
  }

  /* Pushed like iOS and watchOS navigation: the next screen comes in from the
     right and the old one leaves to the left; going back does the opposite. */
  img.off {
    opacity: 0;
    transform: translateX(-28%);
    transition:
      transform 360ms cubic-bezier(0.32, 0.72, 0, 1),
      opacity 260ms ease-out;
  }

  img.off.back {
    transform: translateX(28%);
  }

  img.enter {
    animation: enter 360ms cubic-bezier(0.32, 0.72, 0, 1);
  }

  img.enter.back {
    animation-name: enter-back;
  }

  /* Safari's screens change while the iPhone is zoomed out, so they fade
     rather than slide. */
  .phone img.off,
  .phone img.off.back {
    transform: none;
  }

  .phone img.enter,
  .phone img.enter.back {
    animation-name: fade;
  }

  @keyframes fade {
    from {
      opacity: 0;
    }
  }

  @keyframes enter {
    from {
      transform: translateX(28%);
      opacity: 0;
    }
  }

  @keyframes enter-back {
    from {
      transform: translateX(-28%);
      opacity: 0;
    }
  }

  /* A fingertip: it lands, presses, and lets go with a ripple. A finger is
     the same size on both screens, so it is sized in pixels. */
  .tap {
    position: absolute;
    width: 30px;
    aspect-ratio: 1;
    border-radius: 50%;
    translate: -50% -50%;
    /* Grey fill, white ring and a dark outline, so it reads on Safari's
       white sheets as well as on the Watch's black. */
    background: rgba(60, 60, 67, 0.3);
    box-shadow:
      0 0 0 2px rgba(255, 255, 255, 0.95),
      0 0 0 3.5px rgba(0, 0, 0, 0.4),
      0 2px 10px rgba(0, 0, 0, 0.35);
    pointer-events: none;
  }

  .tap::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow:
      0 0 0 2px rgba(255, 255, 255, 0.85),
      0 0 0 3px rgba(0, 0, 0, 0.3);
    opacity: 0;
  }

  .tap.play {
    animation: tap var(--dwell) ease-out both;
  }

  /* No finger while the device is still moving to the step. */
  .tap.away {
    visibility: hidden;
  }

  .tap.play::after {
    animation: ripple var(--dwell) ease-out both;
  }

  @keyframes tap {
    0%,
    18% {
      opacity: 0;
      scale: 1.5;
    }
    32% {
      opacity: 1;
      scale: 1;
    }
    58% {
      scale: 1;
      background-color: rgba(60, 60, 67, 0.3);
    }
    64% {
      scale: 0.78;
      background-color: rgba(60, 60, 67, 0.6);
    }
    72% {
      opacity: 1;
      scale: 1;
      background-color: rgba(60, 60, 67, 0.3);
    }
    86%,
    100% {
      opacity: 0;
      scale: 1;
    }
  }

  @keyframes ripple {
    0%,
    64% {
      opacity: 0;
      scale: 1;
    }
    68% {
      opacity: 1;
    }
    90%,
    100% {
      opacity: 0;
      scale: 1.9;
    }
  }

  .lists {
    display: grid;
    width: 100%;
  }

  ol {
    grid-area: 1 / 1;
    align-self: start;
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 2px;
    visibility: hidden;
  }

  ol.shown {
    visibility: visible;
  }

  ol button {
    position: relative;
    display: flex;
    gap: 10px;
    width: 100%;
    padding: 7px 10px;
    overflow: hidden;
    border-radius: var(--radius-sm);
    text-align: left;
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-tertiary);
    transition:
      color 200ms ease,
      background-color 200ms ease;
  }

  ol button.on {
    color: var(--text-primary);
    background: var(--bg-raised);
  }

  .num {
    flex: none;
    display: grid;
    place-items: center;
    width: 19px;
    height: 19px;
    margin-top: 1px;
    border-radius: 50%;
    border: 1.5px solid currentColor;
    font-size: 11px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .on .num {
    border-color: var(--ink);
    background: var(--ink);
    color: var(--on-ink);
  }

  /* How long until the next screen, while it plays by itself. */
  .bar {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    width: 100%;
    background: var(--text-tertiary);
    opacity: 0.5;
    transform-origin: left;
    animation: fill var(--dwell) linear both;
  }

  @keyframes fill {
    from {
      transform: scaleX(0);
    }
    to {
      transform: scaleX(1);
    }
  }

  @media (hover: hover) {
    ol button:not(.on):hover,
    .parts button:not(.on):hover {
      color: var(--text-secondary);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .device,
    .button,
    .screen,
    img {
      transition: none !important;
      animation: none !important;
    }
  }
</style>
