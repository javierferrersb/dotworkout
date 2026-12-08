<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";
  import { qrMatrix } from "../application/share.js";
  import { t } from "../i18n/locale.svelte.js";

  let { text }: { text: string } = $props();

  let matrix = $derived.by(() => {
    try {
      return qrMatrix(text);
    } catch {
      return undefined;
    }
  });
  // A phone can't open a link to this computer's own dev server, whatever it scans.
  let unreachable = $derived(/^https?:\/\/(localhost|127\.0\.0\.1)/.test(text));
</script>

{#if matrix}
  <div class="qr" style="--cells:{matrix.length}">
    {#each matrix as row, y (y)}
      {#each row as dark, x (x)}
        <i class:dark></i>
      {/each}
    {/each}
  </div>
{:else}
  <p class="alert">
    <TriangleAlert size={16} />
    <span>{t("send.tooBig")}</span>
  </p>
{/if}

{#if unreachable}
  <p class="alert">
    <TriangleAlert size={16} />
    <span>{t("send.localhost")}</span>
  </p>
{/if}

<style>
  .qr {
    display: grid;
    grid-template-columns: repeat(var(--cells), 1fr);
    width: 100%;
    max-width: 260px;
    aspect-ratio: 1;
    margin: 4px auto;
    padding: 14px;
    border: 1px solid var(--hairline);
    background: #ffffff;
    border-radius: 12px;
  }

  .qr i {
    background: transparent;
  }

  .qr i.dark {
    background: #000000;
  }

  .alert {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    margin: 0;
    padding: 10px 12px;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: 13px;
    line-height: 1.45;
    text-align: left;
  }

  .alert :global(svg) {
    flex: none;
    margin-top: 1px;
    color: var(--danger);
  }
</style>
