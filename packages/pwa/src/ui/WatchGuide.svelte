<script module lang="ts">
  import sport from "../assets/watch/1-sport.webp";
  import categories from "../assets/watch/2-categories.webp";
  import custom from "../assets/watch/3-custom.webp";
  import type { MessageKey } from "../i18n/messages.js";

  // Real screens from the Watch, each with the spot to tap marked on it, as a
  // share of the screenshot (they are 396 × 484). The screens are in English
  // whatever the page language; the captions carry the translated labels.
  const SCREENS: readonly {
    src: string;
    alt: MessageKey;
    text: MessageKey;
    x: number;
    y: number;
  }[] = [
    { src: sport, alt: "watch.alt1", text: "watch.step1", x: 84.6, y: 13.4 },
    { src: categories, alt: "watch.alt2", text: "watch.step2", x: 50, y: 66 },
    { src: custom, alt: "watch.alt3", text: "watch.step3", x: 50, y: 37 },
  ];

  // Held so the browser keeps the loads going and the pictures in its cache.
  const preloaded: HTMLImageElement[] = [];

  /**
   * Fetches the screens ahead of time. The guide appears on the same tap that
   * saves the file, and on iOS starting that download cancels the image loads
   * that begin with it, which left the watch showing broken pictures. Call it
   * while the Save button is still on screen.
   */
  export function preloadWatchScreens(): void {
    if (preloaded.length > 0) return;
    for (const screen of SCREENS) {
      const image = new Image();
      image.src = screen.src;
      preloaded.push(image);
    }
  }
</script>

<script lang="ts">
  import { t } from "../i18n/locale.svelte.js";
  import { reduced } from "./motion.js";

  /** How long each screen stays up while it plays by itself. */
  const DWELL = 3000;

  // A screen whose load failed anyway gets two more tries, a moment apart.
  let attempts = $state(SCREENS.map(() => 0));

  function retry(index: number) {
    if (attempts[index]! >= 2) return;
    setTimeout(() => (attempts[index]! += 1), 400);
  }

  function source(index: number): string {
    const tries = attempts[index]!;
    return tries === 0 ? SCREENS[index]!.src : `${SCREENS[index]!.src}?try=${tries}`;
  }

  let step = $state(0);
  // Bumped on every change so the tap animation restarts even on the same step.
  let beat = $state(0);
  let visible = $state(false);
  let seen = false;
  // Which way the last change went, so a screen slides in from the right when
  // moving on (the loop back to the first screen included) and from the left
  // when going back. Nothing slides until the first change.
  let forward = $state(true);
  let moved = $state(false);
  // Someone picked a step themselves: stop playing and let them read it.
  let held = $state(reduced);
  let root: HTMLElement;

  const playing = $derived(visible && !held);

  /** Shows screen `index`, counted past the end to loop round going forward. */
  function show(index: number) {
    const next = (index + SCREENS.length) % SCREENS.length;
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
  <h2>{t("watch.heading")}</h2>

  <div class="demo">
    <button
      class="watch"
      aria-label={t("watch.show", { n: ((step + 1) % SCREENS.length) + 1 })}
      onclick={() => choose(step + 1)}
    >
      <span class="crown" aria-hidden="true"></span>
      <span class="side" aria-hidden="true"></span>
      <span class="screen">
        {#each SCREENS as screen, index (screen.src)}
          <img
            src={source(index)}
            onerror={() => retry(index)}
            alt={index === step ? t(screen.alt) : ""}
            aria-hidden={index !== step}
            class:off={index !== step}
            class:enter={moved && index === step}
            class:back={!forward}
            width="396"
            height="484"
            draggable="false"
          />
        {/each}
        {#key beat}
          <span
            class="tap"
            class:play={playing}
            style:left="{SCREENS[step]!.x}%"
            style:top="{SCREENS[step]!.y}%"
            aria-hidden="true"
          ></span>
        {/key}
      </span>
    </button>

    <ol>
      {#each SCREENS as screen, index (screen.src)}
        <li>
          <button
            class:on={index === step}
            aria-current={index === step ? "step" : undefined}
            onclick={() => choose(index)}
          >
            <span class="num">{index + 1}</span>
            <span class="text">{t(screen.text)}</span>
            {#if index === step && playing}
              {#key beat}
                <span class="bar" aria-hidden="true"></span>
              {/key}
            {/if}
          </button>
        </li>
      {/each}
    </ol>
  </div>
</section>

<style>
  section {
    text-align: left;
    padding: 16px 12px 12px 16px;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-card);
    background: var(--bg-surface);
  }

  h2 {
    margin: 0 0 12px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .demo {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  /* The watch stays dark in both themes, like the real thing. */
  .watch {
    position: relative;
    flex: none;
    width: 118px;
    padding: 7px;
    border-radius: 30px;
    background: linear-gradient(150deg, #3a3a3e, #17171a 55%, #0b0b0c);
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.08),
      0 6px 18px rgba(0, 0, 0, 0.28);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  .crown,
  .side {
    position: absolute;
    right: -3px;
    width: 4px;
    border-radius: 0 3px 3px 0;
    background: linear-gradient(90deg, #202023, #4a4a50);
  }

  .crown {
    top: 30%;
    height: 22px;
  }

  .side {
    top: 58%;
    height: 30px;
    opacity: 0.8;
  }

  .screen {
    position: relative;
    display: block;
    aspect-ratio: 396 / 484;
    overflow: hidden;
    border-radius: 23px;
    background: #000;
  }

  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    transition:
      transform 360ms cubic-bezier(0.32, 0.72, 0, 1),
      opacity 260ms ease-out;
    user-select: none;
  }

  /* Pushed like watchOS navigation: the next screen comes in from the right
     and the old one leaves to the left; going back does the opposite. The
     screen coming in animates from its side, so the loop from the last screen
     to the first still moves forward. */
  img.off {
    transform: translateX(-28%);
    opacity: 0;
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

  /* A fingertip: it lands, presses, and lets go with a ripple. */
  .tap {
    position: absolute;
    width: 22%;
    aspect-ratio: 1;
    border-radius: 50%;
    translate: -50% -50%;
    background: rgba(255, 255, 255, 0.28);
    box-shadow:
      0 0 0 2px rgba(255, 255, 255, 0.9),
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

  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 2px;
    min-width: 0;
  }

  ol button {
    position: relative;
    display: flex;
    gap: 9px;
    width: 100%;
    padding: 7px 8px;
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
    ol button:not(.on):hover {
      color: var(--text-secondary);
    }
  }

  @media (max-width: 340px) {
    .demo {
      flex-direction: column;
      align-items: stretch;
    }

    .watch {
      align-self: center;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    img {
      transition: none;
      animation: none !important;
    }
  }
</style>
