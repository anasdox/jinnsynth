<script lang="ts">
  import PromptInput from './components/PromptInput.svelte';
  import PatchViewer from './components/PatchViewer.svelte';
  import TheoryPanel from './components/TheoryPanel.svelte';
  import MidiPanel from './components/MidiPanel.svelte';
  import { generatePatchFromText, explainPatch, refinePatch } from './generator/api';
  import { DEFAULT_PATCH, type Patch, type Explanation } from '../core';

  let prompt = '';
  let patch: Patch = DEFAULT_PATCH;
  let issues: string[] = [];
  let explanation: Explanation | null = null;
  let changes: string[] = [];
  let busy = false;
  let error = '';

  async function runWith<T>(fn: () => Promise<T>): Promise<T | null> {
    busy = true;
    error = '';
    try {
      return await fn();
    } catch (e) {
      error = (e as Error).message;
      return null;
    } finally {
      busy = false;
    }
  }

  async function onGenerate(e: CustomEvent<string>) {
    const text = e.detail;
    prompt = text;
    changes = [];
    const result = await runWith(() => generatePatchFromText(text));
    if (!result) return;
    patch = result.patch;
    issues = result.issues;
    // Kick off explanation in parallel-ish — don't block the user.
    explanation = null;
    runWith(() => explainPatch(patch, prompt)).then((ex) => {
      if (ex) explanation = ex;
    });
  }

  async function onRefine(e: CustomEvent<string>) {
    const instruction = e.detail;
    const result = await runWith(() => refinePatch(patch, instruction));
    if (!result) return;
    patch = result.updated_patch;
    issues = result.issues;
    changes = result.changes_explanation;
    runWith(() => explainPatch(patch, `${prompt} :: refinement: ${instruction}`)).then((ex) => {
      if (ex) explanation = ex;
    });
  }

  function onPresetLoaded(e: CustomEvent<{ patch: Patch; prompt: string }>) {
    patch = e.detail.patch;
    prompt = e.detail.prompt;
    issues = [];
    changes = [];
    explanation = null;
  }

  function onRandomized(e: CustomEvent<Patch>) {
    patch = e.detail;
    changes = ['Random variation applied locally — filter, envelopes, FM index and LFOs nudged.'];
    explanation = null;
  }
</script>

<main class="app">
  <header>
    <h1><span class="accent">jinn</span>synth</h1>
    <span class="subtitle">language → MicroMonsta 2 patch + theory</span>
    {#if error}
      <span class="tag warn" style="margin-left:auto">{error}</span>
    {/if}
  </header>

  <div class="split">
    <PromptInput {busy} bind:value={prompt} on:generate={onGenerate} on:refine={onRefine} />
    <MidiPanel {patch} {prompt} on:presetLoaded={onPresetLoaded} on:randomized={onRandomized} />
  </div>

  <div class="split">
    <TheoryPanel {explanation} loading={busy} {changes} />
    <PatchViewer {patch} {issues} />
  </div>
</main>
