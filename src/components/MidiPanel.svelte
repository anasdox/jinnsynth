<script lang="ts">
  import { onMount, onDestroy, createEventDispatcher } from 'svelte';
  import { isLikelyMicroMonsta, randomizePatch, type Patch } from '../../core';
  import {
    listOutputs,
    listInputs,
    selectOutput,
    selectInput,
    autoSelectMicroMonsta,
    onConnectionChange,
    onMidiActivity,
    getMessageCount,
    describeLastStatusByte,
    type MidiPortInfo,
  } from '../midi/webmidi';
  import {
    sendPatchAsSysEx,
    sendPatchAsNRPN,
    pingMicroMonsta,
    type SendReport,
  } from '../midi/micromonsta';
  import { listPresets, savePreset, deletePreset, loadPreset, type StoredPreset } from '../presets/presets';

  export let patch: Patch;
  export let prompt = '';

  const dispatch = createEventDispatcher<{
    presetLoaded: { patch: Patch; prompt: string };
    randomized: Patch;
  }>();

  // ── MIDI state ─────────────────────────────────────────────────────────────
  // Status meaning:
  //  idle / searching / not-found  → red or yellow, can't send
  //  detected   → output paired, no input — yellow (can send, no feedback)
  //  connected  → both ports paired — green (full bus access)
  //  Identity-request reply only adds firmware info, never downgrades status.
  type Status = 'idle' | 'searching' | 'not-found' | 'detected' | 'connected';
  let status: Status = 'idle';
  let statusReason = '';
  let firmware = '';

  let outputs: MidiPortInfo[] = [];
  let inputs: MidiPortInfo[] = [];
  let selectedOutputId = '';
  let selectedInputId = '';
  let lastReport: SendReport | null = null;
  let midiError = '';
  let msgCount = 0;
  let lastMsgKind = '';

  // Send-button feedback: brief in-flight state + an animated "just sent"
  // banner that fades after a couple of seconds so the user has clear
  // confirmation without permanent UI clutter.
  let sending: 'sysex' | 'nrpn' | null = null;
  let justSent = false;
  let justSentTimer: ReturnType<typeof setTimeout> | null = null;

  let presets: StoredPreset[] = [];
  let presetName = '';
  let unsubConnection: (() => void) | null = null;
  let unsubActivity: (() => void) | null = null;

  // Detect-and-verify cycle. Re-runs whenever ports change (plug/unplug).
  async function detect(verifyOnFind = true) {
    midiError = '';
    status = 'searching';
    statusReason = '';
    firmware = '';
    try {
      outputs = await listOutputs();
      inputs = await listInputs();
      const { output, input } = await autoSelectMicroMonsta();
      if (output) {
        selectedOutputId = output.id;
        if (input) {
          selectedInputId = input.id;
          // Both ports paired → that's the green light. We don't wait for a
          // round-trip because not every MM2 firmware replies to probes.
          status = 'connected';
          statusReason = output.name;
        } else {
          // Output only — we can send patches but have no feedback channel.
          status = 'detected';
          statusReason = `${output.name} — no matching input port; pick one below if you want activity feedback`;
        }
        // Best-effort identity probe in the background; result populates the
        // firmware badge but never downgrades the green status.
        if (verifyOnFind && input) verify();
      } else {
        // No MM2 by name. Fall back to first available output so the user
        // can still send manually (e.g. through a generic USB-MIDI host).
        if (outputs.length) {
          selectedOutputId = outputs[0].id;
          await selectOutput(selectedOutputId);
        }
        status = outputs.length ? 'not-found' : 'idle';
        statusReason = outputs.length
          ? 'no port name contains "MicroMonsta" — pick one manually'
          : 'no MIDI outputs detected';
      }
    } catch (e) {
      midiError = (e as Error).message;
      status = 'idle';
    }
  }

  async function verify() {
    if (!selectedOutputId) return;
    // Optional round-trip: tries Universal Identity Request, accepts either
    // a parseable Identity Reply (gives firmware bytes) or any vendor-prefixed
    // Audiothingies SysEx. Purely informational — never downgrades status.
    const result = await pingMicroMonsta(500);
    if (result.verified) {
      firmware = result.firmware ?? '';
      // Promote 'detected' → 'connected' if we now know the device is alive.
      if ((status as Status) === 'detected') status = 'connected';
      if (firmware) statusReason = `firmware ${firmware}`;
    }
    // No-reply is silent: the user already has a green light from port pairing.
  }

  async function onOutputChange() {
    if (!selectedOutputId) return;
    try {
      await selectOutput(selectedOutputId);
      const out = outputs.find((o) => o.id === selectedOutputId);
      // If the user picked an MM2 manually, also try to pair its input.
      if (out && isLikelyMicroMonsta(out.name)) {
        const inp = inputs.find((i) => isLikelyMicroMonsta(i.name));
        if (inp) {
          selectedInputId = inp.id;
          await selectInput(inp.id);
          status = 'connected';
          statusReason = out.name;
        } else {
          status = 'detected';
          statusReason = `${out.name} (no MM2 input port found)`;
        }
      } else if (out) {
        status = selectedInputId ? 'connected' : 'detected';
        statusReason = `${out.name} (manual; not an MM2 by name)`;
      }
    } catch (e) {
      midiError = (e as Error).message;
    }
  }

  async function onInputChange() {
    if (!selectedInputId) return;
    try {
      await selectInput(selectedInputId);
    } catch (e) {
      midiError = (e as Error).message;
    }
  }

  async function send(mode: 'sysex' | 'nrpn' = 'sysex') {
    if (sending) return;
    midiError = '';
    sending = mode;
    justSent = false;
    if (justSentTimer) clearTimeout(justSentTimer);
    try {
      lastReport = mode === 'sysex' ? await sendPatchAsSysEx(patch) : await sendPatchAsNRPN(patch);
      justSent = true;
      justSentTimer = setTimeout(() => { justSent = false; }, 2500);
    } catch (e) {
      midiError = (e as Error).message;
      lastReport = null;
    } finally {
      sending = null;
    }
  }

  // ── Presets / variations ───────────────────────────────────────────────────
  function refreshPresets() { presets = listPresets(); }
  function onSave() { savePreset(presetName.trim() || patch.name, prompt, patch); presetName = ''; refreshPresets(); }
  function onLoad(name: string) {
    const entry = loadPreset(name);
    if (entry) dispatch('presetLoaded', { patch: entry.patch, prompt: entry.prompt });
  }
  function onDelete(name: string) { deletePreset(name); refreshPresets(); }
  function onRandomize() { dispatch('randomized', randomizePatch(patch, 0.2)); }

  // ── Lifecycle ──────────────────────────────────────────────────────────────
  onMount(async () => {
    refreshPresets();
    // Subscribe BEFORE the first detect() so the MM2's reply to the initial
    // Identity Request can flip us straight to verified. (If we subscribed
    // after, the reply would arrive during the unsubscribed window and we'd
    // be stuck at "detected — no SysEx reply" until the user does something.)
    unsubActivity = onMidiActivity(() => {
      msgCount = getMessageCount();
      lastMsgKind = describeLastStatusByte();
      // Any incoming message promotes 'detected' (or earlier states) to
      // 'connected'. Doesn't overwrite a firmware reason already set.
      if (status === 'detected' || status === 'searching') {
        status = 'connected';
        if (!firmware) statusReason = `live (${lastMsgKind} received)`;
      }
    });
    unsubConnection = onConnectionChange(() => detect(false));
    await detect(true);
  });
  onDestroy(() => {
    unsubConnection?.();
    unsubActivity?.();
    if (justSentTimer) clearTimeout(justSentTimer);
  });

  // ── Status presentation ────────────────────────────────────────────────────
  const statusLabel: Record<Status, string> = {
    idle: 'No MIDI access yet',
    searching: 'Searching…',
    'not-found': 'MicroMonsta not detected',
    detected: 'MicroMonsta found (output only)',
    connected: 'MicroMonsta connected',
  };
</script>

<div class="panel">
  <h2>MIDI · Presets · Variations</h2>

  <div class="status-row">
    <span class="dot dot-{status}" aria-hidden="true"></span>
    <strong>{statusLabel[status]}</strong>
    {#if statusReason}
      <span class="muted small">— {statusReason}</span>
    {/if}
    <span class="grow"></span>
    <button on:click={() => detect(true)} title="Re-scan MIDI ports">Rescan</button>
    <button on:click={verify} disabled={!selectedOutputId} title="SysEx Identity Request round-trip">
      Verify
    </button>
  </div>

  <h3>MIDI output</h3>
  <div class="row grow">
    <select class="grow" bind:value={selectedOutputId} on:change={onOutputChange}>
      <option value="" disabled>{outputs.length ? 'Select MIDI output…' : 'No outputs detected'}</option>
      {#each outputs as o}
        <option value={o.id}>{o.name}{o.manufacturer ? ` · ${o.manufacturer}` : ''}</option>
      {/each}
    </select>
    <button
      class="primary send-btn"
      class:sending={sending === 'sysex'}
      class:flash={justSent && lastReport?.mode === 'sysex'}
      on:click={() => send('sysex')}
      disabled={!selectedOutputId || sending !== null}
    >
      {#if sending === 'sysex'}Sending…{:else if justSent && lastReport?.mode === 'sysex'}✓ Sent{:else}Send (SysEx dump){/if}
    </button>
    <button
      class="send-btn"
      class:sending={sending === 'nrpn'}
      class:flash={justSent && lastReport?.mode === 'nrpn'}
      on:click={() => send('nrpn')}
      disabled={!selectedOutputId || sending !== null}
      title="Live-edit per-parameter NRPN"
    >
      {#if sending === 'nrpn'}Sending…{:else if justSent && lastReport?.mode === 'nrpn'}✓ Sent{:else}NRPN{/if}
    </button>
  </div>

  <h3>MIDI input <span class="muted small">— for verification</span></h3>
  <div class="row grow">
    <select class="grow" bind:value={selectedInputId} on:change={onInputChange}>
      <option value="" disabled>{inputs.length ? 'Select MIDI input…' : 'No inputs detected'}</option>
      {#each inputs as i}
        <option value={i.id}>{i.name}{i.manufacturer ? ` · ${i.manufacturer}` : ''}</option>
      {/each}
    </select>
    <span class="tag" title="Total messages received on the selected input">
      RX: {msgCount}{lastMsgKind ? ` · ${lastMsgKind}` : ''}
    </span>
  </div>

  {#if midiError}
    <div class="send-banner err">
      <strong>✗ Send failed</strong>
      <span class="muted small">{midiError}</span>
    </div>
  {:else if justSent && lastReport}
    <div class="send-banner ok">
      <strong>✓ Sent to {lastReport.outputName}</strong>
      <span class="muted small">
        {lastReport.mode === 'sysex' ? `${lastReport.bytes} bytes — SysEx program dump` : `${lastReport.sent.length} param${lastReport.sent.length === 1 ? '' : 's'} via NRPN`}
        {#if lastReport.skipped.length}· {lastReport.skipped.length} skipped{/if}
      </span>
    </div>
  {:else if lastReport}
    <div class="row small muted">
      <span class="tag">last send → {lastReport.outputName}</span>
      <span class="tag">{lastReport.mode}</span>
      {#if lastReport.bytes}
        <span class="tag">{lastReport.bytes} bytes</span>
      {:else}
        <span class="tag">{lastReport.sent.length} param{lastReport.sent.length === 1 ? '' : 's'} sent</span>
      {/if}
      {#if lastReport.skipped.length}
        <span class="tag warn">{lastReport.skipped.length} skipped</span>
      {/if}
    </div>
  {/if}

  <h3>Presets</h3>
  <div class="row grow">
    <input class="grow" type="text" placeholder="Preset name (default: patch name)" bind:value={presetName} />
    <button on:click={onSave}>Save</button>
    <button on:click={onRandomize}>Random variation</button>
  </div>

  {#if presets.length}
    <ul class="bullets">
      {#each presets as p}
        <li>
          <button class="ghost" on:click={() => onLoad(p.name)}>{p.name}</button>
          <span class="muted small">— {new Date(p.savedAt).toLocaleString()}</span>
          <button class="ghost small" on:click={() => onDelete(p.name)}>delete</button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted small">No presets saved yet.</p>
  {/if}
</div>

<style>
  .status-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .grow { flex: 1 1 auto; }
  .dot {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #4a4f5a;
    box-shadow: 0 0 0 0 transparent;
  }
  .dot-searching { background: #d4a14a; animation: pulse 1.2s infinite; }
  .dot-detected { background: #d4a14a; }
  .dot-connected { background: #6ab06a; box-shadow: 0 0 6px #6ab06a; }
  .dot-not-found { background: #d96a4a; }
  @keyframes pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.45; }
  }

  /* Send-button feedback states */
  .send-btn { transition: background 0.15s, transform 0.1s, box-shadow 0.25s; }
  .send-btn.sending { opacity: 0.85; cursor: progress; }
  .send-btn.sending::after {
    content: '';
    display: inline-block;
    width: 8px; height: 8px;
    margin-left: 6px;
    border-radius: 50%;
    background: currentColor;
    animation: pulse 0.8s infinite;
    vertical-align: middle;
  }
  .send-btn.flash {
    background: #6ab06a !important;
    color: #0e0f12 !important;
    border-color: #6ab06a !important;
    box-shadow: 0 0 12px rgba(106, 176, 106, 0.6);
  }

  /* Confirmation / error banner shown right after Send */
  .send-banner {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid var(--border);
    animation: banner-in 0.18s ease-out;
  }
  .send-banner.ok {
    background: rgba(106, 176, 106, 0.12);
    border-color: rgba(106, 176, 106, 0.45);
    color: #d8f0d8;
  }
  .send-banner.err {
    background: rgba(217, 106, 74, 0.12);
    border-color: rgba(217, 106, 74, 0.45);
    color: #f5d4cc;
  }
  @keyframes banner-in {
    from { opacity: 0; transform: translateY(-4px); }
    to   { opacity: 1; transform: translateY(0); }
  }
</style>
