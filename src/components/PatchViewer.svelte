<script lang="ts">
  import type { Patch } from '../../core';

  export let patch: Patch;
  export let issues: string[] = [];

  $: pretty = JSON.stringify(patch, null, 2);

  async function copy() {
    await navigator.clipboard.writeText(pretty);
  }
</script>

<div class="panel">
  <div class="row">
    <h2 style="flex:1">Patch JSON</h2>
    <span class="tag">{patch.name}</span>
    <span class="tag">root: {patch.root_note}</span>
    <button class="ghost" on:click={copy}>Copy</button>
  </div>

  {#if issues.length}
    <div class="row">
      <span class="tag warn">{issues.length} issue{issues.length > 1 ? 's' : ''} auto-fixed</span>
      <span class="muted small">{issues.join(' • ')}</span>
    </div>
  {/if}

  <pre class="json">{pretty}</pre>
</div>
