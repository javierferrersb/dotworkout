<script lang="ts">
  import { tick } from "svelte";
  import { fly } from "svelte/transition";
  import { ChevronDown, Download, Ellipsis, MessageCircle, QrCode } from "@lucide/svelte";
  import type { CompositionSession } from "../../application/compositionSession.svelte.js";
  import { whatsappLink, workoutLink, type ShareRoute } from "../../application/share.js";
  import { download } from "../../application/workoutFile.js";
  import { stepMeasure } from "../../i18n/format.js";
  import { keys } from "../../i18n/keys.svelte.js";
  import { t } from "../../i18n/locale.svelte.js";
  import InstallHelp from "../InstallHelp.svelte";
  import Kbd from "../Kbd.svelte";
  import { menuKeydown } from "../menuKeys.js";
  import { ms } from "../motion.js";
  import { isDesktop, isIos, isIphone } from "../platform.js";
  import ScanDialog from "../ScanDialog.svelte";
  import { toasts } from "../toast.svelte.js";

  const HELP_KEY = "dotworkout.installHelpSeen";

  interface Props {
    session: CompositionSession;
  }
  let { session }: Props = $props();

  let menu = $state(false);
  let shareButton = $state<HTMLButtonElement | undefined>(undefined);
  let shareItems = $state<HTMLButtonElement[]>([]);
  let sending = $state(false);
  let helping = $state<ShareRoute | undefined>(undefined);
  // The help is mounted ahead of time only on iOS, where the download cancels
  // picture loads that start with it, and not at all once it's turned off, so
  // nobody else loads its screenshots on every visit.
  let helpMounted = $state(isIos && !helpTurnedOff());
  let root = $state<HTMLDivElement | undefined>(undefined);
  // A hidden copy of the full desktop row, so its width is known even while
  // the row is folded into the menu.
  let measure = $state<HTMLDivElement | undefined>(undefined);
  /** On a computer: whether the full row lacks room, so WhatsApp and Download fold into More. */
  let folded = $state(false);

  $effect(() => {
    if (!isDesktop || root === undefined || measure === undefined) return;
    const bar = root;
    const row = measure;
    const nav = bar.parentElement;
    if (nav === null) return;
    const fit = () => (folded = row.offsetWidth > roomFor(bar, nav));
    const watcher = new ResizeObserver(fit);
    watcher.observe(nav);
    watcher.observe(row);
    fit();
    return () => watcher.disconnect();
  });

  /**
   * The width the row may take: the whole bar when it is pinned to the bottom
   * of a narrow window, else what the top bar's other items leave free.
   */
  function roomFor(bar: HTMLElement, nav: HTMLElement): number {
    const own = getComputedStyle(bar);
    if (own.position === "fixed") {
      return bar.clientWidth - parseFloat(own.paddingLeft) - parseFloat(own.paddingRight);
    }
    const style = getComputedStyle(nav);
    const items = [...nav.children].filter(
      (item) => !["absolute", "fixed"].includes(getComputedStyle(item).position),
    );
    const others = items
      .filter((item) => item !== bar && !item.classList.contains("grow"))
      .reduce((sum, item) => sum + item.getBoundingClientRect().width, 0);
    const gaps = (parseFloat(style.columnGap) || 0) * (items.length - 1);
    return (
      nav.clientWidth -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight) -
      others -
      gaps
    );
  }

  let empty = $derived(session.steps.length === 0);

  /**
   * Whether the workout can leave as it is. A step still waiting on a value is
   * opened at that field rather than greying out the button with no reason.
   */
  function ready(): boolean {
    if (empty) return false;
    if (session.attendToUnfinished()) {
      toasts.show(t("builder.unfinished"), "warn");
      return false;
    }
    const problem = session.preview.validation?.errors[0];
    if (problem !== undefined) {
      toasts.show(problem.message, "warn");
      return false;
    }
    return true;
  }

  function helpTurnedOff(): boolean {
    try {
      return localStorage.getItem(HELP_KEY) === "1";
    } catch {
      return true;
    }
  }

  function offerHelp(route: ShareRoute) {
    if (helpTurnedOff()) return;
    helpMounted = true;
    helping = route;
  }

  function closeHelp(suppress: boolean) {
    helping = undefined;
    if (!suppress) return;
    try {
      localStorage.setItem(HELP_KEY, "1");
    } catch {
      return;
    }
  }

  /** The main action, for Ctrl+S: Scan to phone on a computer, else Download. */
  export function primary() {
    if (isDesktop) {
      menu = false;
      scan();
    } else {
      save();
    }
  }

  function save() {
    menu = false;
    if (!ready()) return;
    toasts.show(t("rail.saved", { file: download(session.workout) }), "success");
    offerHelp("download");
  }

  function whatsapp() {
    menu = false;
    if (!ready()) return;
    const summary = session.blocks
      .map(stepMeasure)
      .filter((part) => part !== "")
      .join(" · ");
    window.open(whatsappLink(session.workout, summary), "_blank", "noopener");
    offerHelp("chat");
  }

  function scan() {
    menu = false;
    if (ready()) sending = true;
  }

  function openShare() {
    menu = true;
    void tick().then(() => shareItems[0]?.focus());
  }

  function closeShare(refocus: boolean) {
    menu = false;
    if (refocus) shareButton?.focus();
  }

  function away(event: MouseEvent) {
    if (menu && root !== undefined && !root.contains(event.target as Node)) menu = false;
  }
</script>

<svelte:window onclick={away} />

{#snippet whatsappLabel()}
  <MessageCircle size={15} strokeWidth={2} />
  {t("builder.whatsapp")}
{/snippet}

<!-- The Ctrl+S label goes on whichever action is the main one. -->
{#snippet downloadLabel(shortcut: boolean)}
  <Download size={15} strokeWidth={2} />
  {t("rail.download")}
  {#if shortcut}
    <span class="shortcut"><Kbd label={keys.save} tone="onAccent" /></span>
  {/if}
{/snippet}

{#snippet scanLabel(shortcut: boolean)}
  <QrCode size={15} strokeWidth={2} />
  {t("rail.scan")}
  {#if shortcut}
    <span class="shortcut"><Kbd label={keys.save} tone="onAccent" /></span>
  {/if}
{/snippet}

{#if isDesktop}
  <!-- A computer can't put the workout on the Watch, so passing it to the
       iPhone is the main action here, and every action shows while it fits. -->
  <div class="export" bind:this={root}>
    {#if folded}
      <div class="share">
        <button
          bind:this={shareButton}
          type="button"
          class="secondary more"
          aria-label={t("builder.more")}
          aria-haspopup="menu"
          aria-expanded={menu}
          disabled={empty}
          onclick={() => (menu ? closeShare(false) : openShare())}
          onkeydown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              openShare();
            }
          }}
        >
          <Ellipsis size={16} strokeWidth={2} />
        </button>
        {#if menu}
          <div
            class="popover"
            role="menu"
            tabindex="-1"
            transition:fly={{ y: -4, duration: ms(140) }}
            onkeydown={(event) => menuKeydown(event, shareItems, closeShare)}
          >
            <button bind:this={shareItems[0]} type="button" role="menuitem" onclick={whatsapp}>
              {@render whatsappLabel()}
            </button>
            <button bind:this={shareItems[1]} type="button" role="menuitem" onclick={save}>
              {@render downloadLabel(false)}
            </button>
          </div>
        {/if}
      </div>
    {:else}
      <button type="button" class="secondary" disabled={empty} onclick={whatsapp}>
        {@render whatsappLabel()}
      </button>
      <button type="button" class="secondary" disabled={empty} onclick={save}>
        {@render downloadLabel(false)}
      </button>
    {/if}
    <button type="button" class="primary" disabled={empty} onclick={scan}>
      {@render scanLabel(true)}
    </button>

    <div class="measure" bind:this={measure} aria-hidden="true" inert>
      <span class="secondary">{@render whatsappLabel()}</span>
      <span class="secondary">{@render downloadLabel(false)}</span>
      <span class="primary">{@render scanLabel(true)}</span>
    </div>
  </div>
{:else}
  <div class="export" bind:this={root}>
    <div class="share">
      <button
        bind:this={shareButton}
        type="button"
        class="secondary"
        aria-haspopup="menu"
        aria-expanded={menu}
        disabled={empty}
        onclick={() => (menu ? closeShare(false) : openShare())}
        onkeydown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            openShare();
          }
        }}
      >
        {t("builder.share")}
        <ChevronDown size={14} strokeWidth={2} />
      </button>
      {#if menu}
        <div
          class="popover"
          role="menu"
          tabindex="-1"
          transition:fly={{ y: -4, duration: ms(140) }}
          onkeydown={(event) => menuKeydown(event, shareItems, closeShare)}
        >
          <button bind:this={shareItems[0]} type="button" role="menuitem" onclick={whatsapp}>
            {@render whatsappLabel()}
          </button>
          <!-- The QR code carries the workout to the phone; on that phone it has nowhere to go. -->
          {#if !isIphone}
            <button bind:this={shareItems[1]} type="button" role="menuitem" onclick={scan}>
              {@render scanLabel(false)}
            </button>
          {/if}
        </div>
      {/if}
    </div>

    <button type="button" class="primary" disabled={empty} onclick={save}>
      {@render downloadLabel(true)}
    </button>
  </div>
{/if}

{#if sending}
  <ScanDialog link={workoutLink(session.workout)} copy onclose={() => (sending = false)} />
{/if}
{#if helpMounted}
  <InstallHelp open={helping !== undefined} source={helping ?? "download"} onclose={closeHelp} />
{/if}

<style>
  .export {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .export {
    position: relative;
  }

  .share {
    position: relative;
  }

  .more {
    width: 32px;
    padding: 0;
  }

  /* Laid out like the real row, but out of sight and out of the flow. It
     grows leftward from the bar's right edge, so it never sticks out past the
     window and makes the page wider. */
  .measure {
    position: absolute;
    top: 0;
    right: 0;
    display: flex;
    gap: 8px;
    visibility: hidden;
    pointer-events: none;
  }

  /* Natural widths only: the phone layout below stretches the real buttons. */
  .measure > span {
    flex: none;
  }

  .primary,
  .secondary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    height: 32px;
    border-radius: var(--radius-control);
    font-size: 13.5px;
    font-weight: 600;
    white-space: nowrap;
    transition:
      background 100ms var(--ease),
      opacity 100ms var(--ease);
  }

  .primary {
    padding: 0 6px 0 12px;
    background: var(--ink);
    color: var(--on-ink);
  }

  @media (hover: hover) and (pointer: fine) {
    .primary:hover:not(:disabled) {
      background: var(--ink-hover);
    }
  }

  .secondary {
    padding: 0 10px 0 12px;
    border: 1px solid var(--hairline-strong);
    background: var(--bg-surface);
    color: var(--text-primary);
    font-weight: 500;
  }

  @media (hover: hover) and (pointer: fine) {
    .secondary:hover:not(:disabled) {
      background: var(--bg-raised);
    }
  }

  button:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .popover {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 40;
    min-width: 200px;
    padding: 4px;
    border: 1px solid var(--hairline);
    border-radius: 10px;
    background: var(--bg-surface);
    box-shadow: var(--shadow-pop);
  }

  [role="menuitem"] {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 8px;
    border-radius: var(--radius-sm);
    color: var(--text-primary);
    font-size: 14px;
    text-align: left;
  }

  .popover:focus {
    outline: none;
  }

  [role="menuitem"]:focus-visible {
    outline: none;
    background: var(--bg-raised);
  }

  @media (hover: hover) and (pointer: fine) {
    [role="menuitem"]:hover {
      outline: none;
      background: var(--bg-raised);
    }
  }

  [role="menuitem"] :global(svg) {
    color: var(--text-secondary);
  }

  /* On a phone the actions leave the top bar and sit at the bottom of the
     screen, under the thumb, with the download taking most of the width. */
  @media (max-width: 760px) {
    .export {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 15;
      padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
      border-top: 1px solid var(--hairline);
      background: var(--bg-surface);
      flex-direction: row-reverse;
    }

    .primary {
      flex: 1;
      height: 44px;
      padding: 0 16px;
      font-size: 15px;
    }

    .secondary {
      height: 44px;
      padding: 0 14px;
    }

    .shortcut {
      display: none;
    }

    .popover {
      top: auto;
      bottom: calc(100% + 8px);
    }
  }

  /* Fingers need about 44pt to hit reliably; a mouse keeps the compact sizes. */
  @media (pointer: coarse) {
    [role="menuitem"] {
      min-height: 44px;
    }
  }
</style>
