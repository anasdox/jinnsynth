<script lang="ts">
  import { createEventDispatcher } from 'svelte';

  export let value = '';
  export let placeholder = 'Describe a sound… e.g. "warm Moroccan oud-like pluck in G, slightly metallic, slow filter sweep"';
  export let busy = false;

  const dispatch = createEventDispatcher<{ generate: string; refine: string }>();

  let refineInstruction = '';

  function onGenerate() {
    if (!value.trim() || busy) return;
    dispatch('generate', value.trim());
  }

  function onRefine() {
    if (!refineInstruction.trim() || busy) return;
    dispatch('refine', refineInstruction.trim());
    refineInstruction = '';
  }
</script>

<div class="panel">
  <h2>Prompt</h2>
  <textarea bind:value {placeholder} rows="4"></textarea>
  <div class="row">
    <button class="primary" on:click={onGenerate} disabled={busy || !value.trim()}>
      {busy ? 'Thinking…' : 'Generate Patch'}
    </button>
    <span class="muted small">Tip: mention root note, character, articulation, modulation.</span>
  </div>

  <h3>Refine current patch</h3>
  <div class="row grow">
    <input
      class="grow"
      type="text"
      placeholder='e.g. "darker, more FM, longer release"'
      bind:value={refineInstruction}
      on:keydown={(e) => e.key === 'Enter' && onRefine()}
    />
    <button on:click={onRefine} disabled={busy || !refineInstruction.trim()}>Refine</button>
  </div>
</div>
