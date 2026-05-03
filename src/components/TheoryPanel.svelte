<script lang="ts">
  import type { Explanation } from '../../core';

  export let explanation: Explanation | null = null;
  export let loading = false;
  export let changes: string[] = [];

  $: paramEntries = explanation
    ? Object.entries(explanation.parameter_reasoning ?? {})
    : [];
</script>

<div class="panel">
  <h2>Theory & Sound Design</h2>

  {#if loading && !explanation}
    <p class="muted">Reading your patch…</p>
  {:else if !explanation}
    <p class="muted">Generate a patch to see why it sounds the way it does.</p>
  {:else}
    {#if explanation.summary}
      <p>{explanation.summary}</p>
    {/if}

    {#if changes.length}
      <h3>What changed</h3>
      <ul class="bullets">
        {#each changes as c}
          <li>{c}</li>
        {/each}
      </ul>
    {/if}

    {#if explanation.sound_design?.length}
      <h3>Sound design</h3>
      <ul class="bullets">
        {#each explanation.sound_design as s}
          <li>{s}</li>
        {/each}
      </ul>
    {/if}

    {#if explanation.music_theory?.length}
      <h3>Music theory</h3>
      <ul class="bullets">
        {#each explanation.music_theory as t}
          <li>{t}</li>
        {/each}
      </ul>
    {/if}

    {#if paramEntries.length}
      <h3>Why these parameters</h3>
      <dl class="params">
        {#each paramEntries as [k, v]}
          <dt>{k}</dt><dd>{v}</dd>
        {/each}
      </dl>
    {/if}

    {#if explanation.listening_tips?.length}
      <h3>Tips</h3>
      <ul class="bullets">
        {#each explanation.listening_tips as tip}
          <li>{tip}</li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>
