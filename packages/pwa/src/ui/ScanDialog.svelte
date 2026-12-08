<script lang="ts">
  import { fly } from "svelte/transition";
  import { Check, Copy } from "@lucide/svelte";
  import { t } from "../i18n/locale.svelte.js";
  import { modals } from "./modal.svelte.js";
  import QrCode from "./QrCode.svelte";
  import SaveGuide from "./SaveGuide.svelte";

  interface Props {
    /** The workout's link: it carries the whole workout, so the code is just this. */
    link: string;
    /** Offers Copy link too, for the builder, where the link is not in the address bar. */
    copy?: boolean;
    onclose: () => void;
  }
  let { link, copy = false, onclose }: Props = $props();

  let copied = $state(false);

  async function copyLink() {
    await navigator.clipboard.writeText(link);
    copied = true;
    setTimeout(() => (copied = false), 2000);
  }

  let sheet = $state<HTMLElement | undefined>(undefined);

  $effect(() => (sheet === undefined ? undefined : modals.enter(sheet)));
</script>

<svelte:window onkeydown={(event) => event.key === "Escape" && onclose()} />

<!-- Scrolls when the sheet is taller than the window; "safe" keeps the top reachable. -->
<div class="scrim">
  <button class="dismiss" onclick={onclose} aria-label={t("send.close")}></button>

  <div
    class="sheet"
    bind:this={sheet}
    tabindex="-1"
    role="dialog"
    aria-modal="true"
    aria-label={t("send.heading")}
    transition:fly={{ y: 12, duration: 220 }}
  >
    <!-- The code on one side, the steps it leads to on the other. -->
    <div class="scan">
      <h2>{t("send.heading")}</h2>
      <p class="body">{t("handoff.scanBody")}</p>
      <QrCode text={link} />
      {#if copy}
        <button class="copy" onclick={copyLink}>
          {#if copied}
            <Check size={16} /> {t("send.copied")}
          {:else}
            <Copy size={16} /> {t("send.copy")}
          {/if}
        </button>
      {/if}
      <button class="close" onclick={onclose}>{t("send.done")}</button>
    </div>

    <!-- The whole iPhone walk-through, Safari included: the person who scans
         the code lands in Safari, whatever this computer runs. -->
    <div class="steps">
      <SaveGuide sections={["safari", "watch"]} plain />
    </div>
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: grid;
    place-items: center;
    place-items: safe center;
    padding: 24px;
    overflow-y: auto;
    z-index: 20;
  }

  .dismiss {
    position: fixed;
    inset: 0;
    cursor: default;
  }

  .sheet:focus {
    outline: none;
  }

  .sheet {
    position: relative;
    width: min(780px, 100%);
    background: var(--bg-surface);
    border: 1px solid var(--hairline);
    border-radius: 14px;
    padding: 24px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
    align-items: center;
    gap: 28px;
    box-shadow: var(--shadow-pop);
    text-align: left;
  }

  .scan {
    display: grid;
    gap: 14px;
    align-content: center;
  }

  /* The QR code keeps its own breathing room against the guide. */
  .steps {
    padding-left: 28px;
    border-left: 1px solid var(--hairline);
  }

  /* Too narrow for two columns: the code, then the steps below it. */
  @media (max-width: 680px) {
    .sheet {
      width: min(400px, 100%);
      grid-template-columns: minmax(0, 1fr);
      gap: 14px;
    }

    .steps {
      padding-left: 0;
      border-left: none;
    }

    /* Its parts join the single column, so Done can close it, below the steps. */
    .scan {
      display: contents;
    }

    .close {
      order: 1;
    }
  }

  h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.015em;
  }

  .body {
    margin: 0;
    color: var(--text-secondary);
    font-size: 14px;
    line-height: 1.45;
  }

  .copy {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 10px;
    border: 1px solid var(--hairline-strong);
    border-radius: var(--radius-control);
    background: var(--bg-surface);
    color: var(--text-primary);
    font-size: 14px;
    font-weight: 500;
    transition: background 100ms var(--ease);
  }

  @media (hover: hover) and (pointer: fine) {
    .copy:hover {
      background: var(--bg-raised);
    }
  }

  .close {
    padding: 11px;
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--on-ink);
    font-size: 14px;
    font-weight: 600;
    transition: background 120ms var(--ease);
  }

  @media (hover: hover) and (pointer: fine) {
    .close:hover {
      background: var(--ink-hover);
    }
  }
</style>
