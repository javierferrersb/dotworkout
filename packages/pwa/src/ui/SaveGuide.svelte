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
        { src: prompt, alt: "guide.alt1", text: "guide.step1", x: 80, y: 53 },
        { src: arrow, alt: "guide.alt2", text: "guide.step2", x: 28.3, y: 93.4 },
        { src: menu, alt: "guide.alt3", text: "guide.step3", x: 32.6, y: 87.4 },
        { src: downloads, alt: "guide.alt4", text: "guide.step4", x: 32.6, y: 19 },
        { src: fitness, alt: "guide.alt5", text: "guide.step5", x: 50, y: 90.5 },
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
  let { sections }: { sections: readonly SectionId[] } = $props();

  /** How long each screen stays up while it plays by itself. */
  const DWELL = 3000;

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

  let step = $state(0);
  // Bumped on every change so the tap animation restarts even on the same step.
  let beat = $state(0);
  let visible = $state(false);
  let seen = false;
  // Which way the last change went, so a screen slides in from the right when
  // moving on (the loop back to the start included) and from the left when
  // going back. Nothing slides until the first change.
  let forward = $state(true);
  let moved = $state(false);
  // Someone picked a step themselves: stop playing and let them read it.
  let held = $state(reduced);
  let root: HTMLElement;

  const playing = $derived(visible && !held);
  const current = $derived(steps[step]!);
  const section = $derived(SECTIONS[current.id]);

  /** Shows step `index` of the whole run, counted past the end to loop round. */
  function show(index: number) {
    const next = (index + steps.length) % steps.length;
    if (next !== step) {
      forward = index > step;
      moved = true;
    }
    step = next;
    beat += 1;
  }

  function choose(index: number) {
    held = true;
    show(index);
  }

  /** Where `id`'s first step sits in the whole run. */
  function start(id: SectionId): number {
    return steps.findIndex((candidate) => candidate.id === id);
  }

  $effect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        const now = entry !== undefined && entry.intersectionRatio >= 0.5;
        // Start from the first screen the first time it comes into view, so
        // nobody lands halfway through. Later it picks up where it was.
        if (now && !seen) {
          seen = true;
          if (!held) show(0);
        }
        visible = now;
      },
      { threshold: [0, 0.5] },
    );
    observer.observe(root);
    return () => observer.disconnect();
  });

  $effect(() => {
    if (!playing) return;
    void beat;
    const timer = setTimeout(() => show(step + 1), DWELL);
    return () => clearTimeout(timer);
  });
</script>

<section bind:this={root} style:--dwell="{DWELL}ms">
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

  <!-- One display for every part: it is an iPhone for Safari's steps and
       turns into the Watch for the Watch's. -->
  <button
    class="device {section.device}"
    aria-label={t("watch.show", {
      n: (steps[(step + 1) % steps.length]?.index ?? 0) + 1,
    })}
    onclick={() => choose(step + 1)}
  >
    <span class="button one" aria-hidden="true"></span>
    <span class="button two" aria-hidden="true"></span>
    <span class="screen">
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
          style:left="{current.x}%"
          style:top="{current.y}%"
          aria-hidden="true"
        ></span>
      {/key}
    </span>
  </button>

  <!-- Every part's steps share one cell, so the card keeps the height of the
       longest and nothing below it jumps when the demo moves between parts. -->
  <div class="lists">
    {#each sections as id (id)}
      <ol class:shown={current.id === id} inert={current.id !== id} aria-hidden={current.id !== id}>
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
                {#if index === step && playing}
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

  /* The device stays dark in both themes, like the real thing. Its size and
     corners move between an iPhone and a Watch, so one display carries both
     parts. */
  .device {
    --pad: 4px;
    position: relative;
    height: 212px;
    width: calc((212px - 2 * var(--pad)) * 1206 / 2622 + 2 * var(--pad));
    padding: var(--pad);
    border-radius: 22px;
    background: linear-gradient(150deg, #3a3a3e, #17171a 55%, #0b0b0c);
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.08),
      0 6px 18px rgba(0, 0, 0, 0.28);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      width 480ms cubic-bezier(0.32, 0.72, 0, 1),
      border-radius 480ms cubic-bezier(0.32, 0.72, 0, 1),
      padding 480ms cubic-bezier(0.32, 0.72, 0, 1);
  }

  .device.watch {
    --pad: 8px;
    width: calc((212px - 2 * var(--pad)) * 396 / 484 + 2 * var(--pad));
    border-radius: 42px;
  }

  /* The iPhone's side button and the Watch's crown and button. */
  .button {
    position: absolute;
    right: -3px;
    width: 4px;
    border-radius: 0 3px 3px 0;
    background: linear-gradient(90deg, #202023, #4a4a50);
    transition:
      top 480ms cubic-bezier(0.32, 0.72, 0, 1),
      height 480ms cubic-bezier(0.32, 0.72, 0, 1);
  }

  .button.one {
    top: 26%;
    height: 34px;
  }

  .button.two {
    top: 46%;
    height: 0;
  }

  .watch .button.one {
    top: 28%;
    height: 26px;
  }

  .watch .button.two {
    top: 56%;
    height: 36px;
  }

  /* Clipped with clip-path rather than overflow and border-radius: WebKit
     lets sliding (composited) screens spill past rounded corners otherwise. */
  .screen {
    position: relative;
    display: block;
    height: 100%;
    background: #000;
    clip-path: inset(0 round 18px);
    transition: clip-path 480ms cubic-bezier(0.32, 0.72, 0, 1);
  }

  .watch .screen {
    clip-path: inset(0 round 34px);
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
    background: rgba(255, 255, 255, 0.28);
    box-shadow:
      0 0 0 2px rgba(255, 255, 255, 0.92),
      0 0 0 3px rgba(0, 0, 0, 0.25),
      0 2px 10px rgba(0, 0, 0, 0.5);
    pointer-events: none;
  }

  .tap::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.7);
    opacity: 0;
  }

  .tap.play {
    animation: tap var(--dwell) ease-out both;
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
    }
    64% {
      scale: 0.78;
    }
    72% {
      opacity: 1;
      scale: 1;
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
