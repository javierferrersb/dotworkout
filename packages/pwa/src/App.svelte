<script lang="ts">
  import { fade } from "svelte/transition";
  import { Download, PencilLine, QrCode as QrIcon } from "@lucide/svelte";
  import { AppFlow } from "./application/appFlow.svelte.js";
  import { CompositionSession } from "./application/compositionSession.svelte.js";
  import { clearSession, loadSession, saveSession } from "./application/sessionStore.js";
  import { clearInboundWorkout, readInboundWorkout } from "./application/share.js";
  import { saveBytes } from "./application/workoutFile.js";
  import { ACTIVITY_CATALOGUE, type Activity } from "./domain/activity.js";
  import { activityName } from "./i18n/format.js";
  import { locale, t } from "./i18n/locale.svelte.js";
  import ActivityPicker from "./ui/ActivityPicker.svelte";
  import Composer from "./ui/Composer.svelte";
  import SaveGuide from "./ui/SaveGuide.svelte";
  import { watchModality } from "./ui/modality.js";
  import { isDesktop, isIos, isIosSafari } from "./ui/platform.js";
  import ScanHandoff from "./ui/ScanHandoff.svelte";
  import Welcome from "./ui/Welcome.svelte";

  const flow = new AppFlow();
  const session = new CompositionSession();

  const arrivedWithWorkout = readInboundWorkout();

  let inbound = $state(arrivedWithWorkout);
  let restored = $state(false);
  let handoff = $state<"idle" | "saved">("idle");
  // On a computer the shared link can go on to the iPhone as a QR code. The
  // link itself carries the workout, so the code is just the page's address.
  let scanning = $state(false);
  let sharedLink = $state(location.href);

  if (arrivedWithWorkout === undefined) {
    const saved = loadSession();
    const activity =
      saved === undefined
        ? undefined
        : ACTIVITY_CATALOGUE.find((candidate) => candidate.id === saved.activityId);
    if (saved !== undefined && activity !== undefined) {
      session.restore(activity, saved.title, saved.blocks, saved.cursor);
      flow.go(saved.stage);
      restored = saved.stage === "compose" && saved.blocks.length > 0;
    }
  }

  $effect(() => {
    flow.applyTheme();
  });

  $effect(() => {
    locale.apply();
  });

  $effect(() => flow.watchSystem());

  $effect(() => watchModality());

  const resumedSnapshot = JSON.stringify(session.snapshot);

  $effect(() => {
    if (inbound !== undefined) return;
    saveSession({ ...session.snapshot, stage: flow.stage });
  });

  $effect(() => {
    if (!restored) return;
    if (JSON.stringify(session.snapshot) !== resumedSnapshot) restored = false;
  });

  $effect(() => {
    if (!restored) return;
    const timer = setTimeout(() => (restored = false), 8000);
    return () => clearTimeout(timer);
  });

  function keepInbound() {
    if (inbound === undefined) return;
    saveBytes(inbound.bytes, inbound.title);
    handoff = "saved";
  }

  function leaveInbound() {
    clearInboundWorkout();
    inbound = undefined;
    handoff = "idle";
    scanning = false;
  }

  function onHashChange() {
    const arriving = readInboundWorkout();
    if (arriving === undefined) return;
    inbound = arriving;
    handoff = "idle";
    scanning = false;
    sharedLink = location.href;
  }

  function startOver() {
    clearSession();
    location.reload();
  }

  function onKeydown(event: KeyboardEvent) {
    if (flow.stage === "welcome" && event.key === "Enter" && inbound === undefined) {
      event.preventDefault();
      flow.go("choose");
    }
  }

  // Picking the sport you were already building keeps the steps; another sport
  // starts clean, since its goals and targets differ. The title is editable in
  // the builder, so there is no separate screen for it.
  function pick(activity: Activity) {
    if (activity.id !== session.activity.id || session.steps.length === 0) {
      session.chooseActivity(activity);
      session.title = t("naming.defaultTitle", { activity: activityName(activity.id) });
    }
    flow.go("compose");
  }
</script>

<svelte:window onkeydown={onKeydown} onhashchange={onHashChange} />

<div class="stack">
  {#if inbound !== undefined}
    <div class="screen">
      <div class="handoff">
        <div class="sheet">
          <h1>{inbound.title}</h1>
          {#if handoff === "idle"}
            <p>{t("handoff.body")}</p>
            {#if isDesktop}
              <!-- A computer can't put it on the Watch, so passing it to the
                   iPhone comes first and saving here second. -->
              <button class="scan" onclick={() => (scanning = true)}>
                <QrIcon size={16} strokeWidth={2} />
                {t("handoff.scan")}
              </button>
              <button class="ghost" onclick={keepInbound}>
                <Download size={16} strokeWidth={2} />
                {t("handoff.save")}
              </button>
            {:else}
              <button onclick={keepInbound}>
                <Download size={16} strokeWidth={2} />
                {t("handoff.save")}
              </button>
            {/if}
          {:else}
            <p class="done">{t("handoff.saved")}</p>
          {/if}
          <!-- Mounted, hidden, before Save is tapped: the download that tap
               starts on iOS cancels any picture still loading, so the guide's
               screens have to be in by then. -->
          <div class="guide" hidden={handoff === "idle"}>
            {#if isDesktop}
              <!-- Only an iPhone puts a workout on the Watch. -->
              <p>{t("handoff.toPhone")}</p>
            {:else if !isIos}
              <!-- An Android phone has no Share menu here and no QR code to
                   show, so the way on is the same link, opened on the iPhone. -->
              <p>{t("handoff.toIphone")}</p>
            {/if}
            <SaveGuide sections={isIosSafari ? ["safari", "watch"] : ["watch"]} />
          </div>
          {#if handoff !== "idle"}
            {#if isDesktop}
              <button class="scan" onclick={() => (scanning = true)}>
                <QrIcon size={16} strokeWidth={2} />
                {t("handoff.scan")}
              </button>
              <button class="ghost" onclick={keepInbound}>
                <Download size={16} strokeWidth={2} />
                {t("handoff.again")}
              </button>
            {:else}
              <button onclick={keepInbound}>
                <Download size={16} strokeWidth={2} />
                {t("handoff.again")}
              </button>
            {/if}
          {/if}
          <!-- On a phone it is a quiet link, so Save is the one obvious action;
               it stays, as the only way from a shared link to the builder. -->
          <button class:ghost={isDesktop} class:link={!isDesktop} onclick={leaveInbound}>
            <PencilLine size={isDesktop ? 16 : 14} strokeWidth={2} />
            {t("handoff.mine")}
          </button>
        </div>
      </div>
    </div>
    {#if scanning}
      <ScanHandoff link={sharedLink} onclose={() => (scanning = false)} />
    {/if}
  {:else if flow.stage === "welcome"}
    <div class="screen" out:fade={{ duration: 120 }}>
      <Welcome oncontinue={() => flow.go("choose")} />
    </div>
  {:else if flow.stage === "choose"}
    <div class="screen" out:fade={{ duration: 120 }}>
      <ActivityPicker
        onpick={pick}
        onback={() => flow.go("welcome")}
        current={session.steps.length > 0 ? session.activity.id : undefined}
      />
    </div>
  {:else}
    <div class="screen">
      <Composer
        {session}
        themeChoice={flow.themeChoice}
        onback={() => flow.go("choose")}
        ontheme={(choice) => flow.setTheme(choice)}
      />
    </div>
  {/if}

  {#if restored}
    <div class="resumed" transition:fade={{ duration: 180 }}>
      <span>{t("resume.text")}</span>
      <button onclick={() => (restored = false)}>{t("resume.ok")}</button>
      <button class="link" onclick={startOver}>{t("resume.fresh")}</button>
    </div>
  {/if}
</div>

<style>
  .stack {
    position: relative;
    height: 100%;
    overflow: hidden;
  }

  .screen {
    position: absolute;
    inset: 0;
    background: var(--bg-canvas);
  }

  /* Scrolls once saved: the Safari and Watch guides together are taller than a
     phone, and "safe" keeps the top reachable instead of centring it away.
     Safari before 17.6 drops the "safe" line, so plain centring comes first. */
  .handoff {
    height: 100%;
    display: grid;
    place-items: center;
    place-items: safe center;
    padding: 32px;
    overflow-y: auto;
  }

  .sheet {
    width: min(400px, 100%);
    display: grid;
    gap: 12px;
    text-align: center;
  }

  h1 {
    margin: 0;
    font-size: 26px;
    font-weight: 600;
    letter-spacing: -0.025em;
  }

  .sheet p {
    margin: 0 0 8px;
    color: var(--text-secondary);
    font-size: 15px;
    line-height: 1.5;
  }

  .done {
    color: var(--success);
  }

  .sheet button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }

  button {
    padding: 12px;
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--on-ink);
    font-size: 15px;
    font-weight: 600;
  }

  .ghost {
    border: 1px solid var(--hairline-strong);
    background: var(--bg-surface);
    color: var(--text-primary);
    font-weight: 500;
  }

  .sheet .link {
    justify-self: center;
    gap: 6px;
    margin-top: 6px;
    padding: 8px;
    background: none;
    color: var(--text-secondary);
    font-size: 14px;
    font-weight: 500;
  }

  .resumed {
    position: absolute;
    left: 50%;
    bottom: 22px;
    transform: translateX(-50%);
    z-index: 30;
    display: flex;
    align-items: center;
    gap: 12px;
    /* Never wider than the screen: Spanish runs 420px, which hangs off both
       edges of a phone, and a narrow phone loses the English wording too. */
    max-width: calc(100% - 24px);
    padding: 8px 8px 8px 16px;
    border: 1px solid var(--hairline-strong);
    border-radius: 12px;
    background: var(--bg-surface);
    box-shadow: var(--shadow-pop);
    font-size: 13px;
    white-space: nowrap;
  }

  @media (max-width: 560px) {
    /* Below the top bar rather than above the sheet: the sheet is the primary
       action bar down there, its height moves with its contents, and the pill
       was landing squarely on the download button. */
    .resumed {
      top: 58px;
      bottom: auto;
      left: 12px;
      right: 12px;
      transform: none;
      max-width: none;
      flex-wrap: wrap;
      justify-content: center;
      padding: 12px 14px;
      white-space: normal;
      text-align: center;
    }

    .resumed span {
      flex: 1 0 100%;
    }
  }

  .resumed button {
    padding: 6px 12px;
    font-size: 13px;
  }

  .resumed .link {
    background: none;
    color: var(--text-secondary);
    font-weight: 500;
    padding: 6px 6px;
  }

  @media (hover: hover) and (pointer: fine) {
    .resumed .link:hover {
      color: var(--text-primary);
    }
  }
</style>
