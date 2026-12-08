<script lang="ts">
  import { untrack } from "svelte";
  import { Info, Smartphone } from "@lucide/svelte";
  import type { ShareRoute } from "../application/share.js";
  import { t } from "../i18n/locale.svelte.js";
  import { modals } from "./modal.svelte.js";
  import { isIos, isIosSafari } from "./platform.js";
  import SaveGuide from "./SaveGuide.svelte";

  interface Props {
    /** Shown or not. It stays mounted either way: see below. */
    open: boolean;
    source: ShareRoute;
    onclose: (suppress: boolean) => void;
  }
  let { open, source, onclose }: Props = $props();

  let suppress = $state(false);

  // Each showing restarts the guide from its first step, with the box
  // unticked, as a freshly opened sheet would be.
  let showings = $state(0);
  $effect(() => {
    if (!open) return;
    untrack(() => {
      showings += 1;
      suppress = false;
    });
  });

  let sheet = $state<HTMLElement | undefined>(undefined);
  let scrim = $state<HTMLElement | undefined>(undefined);

  $effect(() => (open && sheet !== undefined ? modals.enter(sheet) : undefined));

  // It stays mounted between showings, so start each one at the top: on a
  // phone the sheet is taller than the screen and would open part-scrolled.
  $effect(() => {
    if (open && scrim !== undefined) scrim.scrollTop = 0;
  });
</script>

<svelte:window onkeydown={(event) => open && event.key === "Escape" && onclose(suppress)} />

<!-- Mounted, hidden, from the start rather than when Download is pressed:
     the download that press starts on iOS cancels any picture still loading,
     so the guide's screens have to be in by then. -->
<div class="scrim" hidden={!open} bind:this={scrim}>
  <button class="dismiss" onclick={() => onclose(suppress)} aria-label={t("send.close")}></button>

  <div
    class="sheet"
    bind:this={sheet}
    tabindex="-1"
    role="dialog"
    aria-modal="true"
    aria-label={t("install.heading")}
  >
    <h2>{t("install.heading")}</h2>

    {#if source === "chat"}
      <ol>
        <li><span class="n">1</span><span>{t("install.chat.step1")}</span></li>
        <li><span class="n">2</span><span>{t("install.chat.step2")}</span></li>
      </ol>
    {/if}

    <div hidden={source !== "download"}>
      <SaveGuide
        sections={isIosSafari ? ["safari", "watch"] : ["watch"]}
        plain
        compact
        showing={showings}
      />
    </div>

    <div class="notes">
      {#if source === "download"}
        {#if isIos}
          <p>
            <Info size={15} strokeWidth={2.2} />
            <span>{t("install.files")}</span>
          </p>
        {:else}
          <!-- Only an iPhone puts a workout on the Watch, so a computer or an
               Android phone has to pass it on first. -->
          <p>
            <Smartphone size={15} strokeWidth={2.2} />
            <span>{t("install.toPhone")}</span>
          </p>
        {/if}
      {/if}
      <p>
        <Info size={15} strokeWidth={2.2} />
        <span>{t("install.reopen")}</span>
      </p>
    </div>

    <label class="suppress">
      <input type="checkbox" bind:checked={suppress} />
      <span>{t("install.dontShow")}</span>
    </label>

    <button class="close" onclick={() => onclose(suppress)}>{t("install.gotIt")}</button>
  </div>
</div>

<style>
  /* Scrolls when the sheet is taller than the screen, as it is on a phone
     with the guide in it; "safe" keeps the top reachable. */
  .scrim {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: grid;
    place-items: center;
    place-items: safe center;
    padding: 24px;
    overflow-y: auto;
    z-index: 25;
  }

  .scrim[hidden] {
    display: none;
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
    width: min(400px, 100%);
    background: var(--bg-surface);
    border: 1px solid var(--hairline);
    border-radius: 14px;
    padding: 20px;
    display: grid;
    gap: 14px;
    box-shadow: var(--shadow-pop);
    animation: rise 220ms cubic-bezier(0.32, 0.72, 0, 1);
  }

  @keyframes rise {
    from {
      opacity: 0;
      translate: 0 12px;
    }
  }

  h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.015em;
  }

  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 12px;
  }

  li {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    color: var(--text-secondary);
    font-size: 14px;
    line-height: 1.5;
  }

  .n {
    display: grid;
    place-items: center;
    flex: none;
    width: 22px;
    height: 22px;
    border: 1px solid var(--hairline-strong);
    border-radius: 50%;
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 500;
  }

  .notes {
    display: grid;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-control);
  }

  .notes p {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    margin: 0;
    color: var(--text-secondary);
    font-size: 13px;
    line-height: 1.45;
  }

  .notes :global(svg) {
    flex: none;
    margin-top: 1px;
    color: var(--text-tertiary);
  }

  .suppress {
    display: flex;
    align-items: center;
    gap: 9px;
    color: var(--text-tertiary);
    font-size: 13px;
    cursor: pointer;
  }

  .suppress input {
    accent-color: var(--ink);
    width: 15px;
    height: 15px;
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

  @media (prefers-reduced-motion: reduce) {
    .sheet {
      animation: none;
    }
  }
</style>
