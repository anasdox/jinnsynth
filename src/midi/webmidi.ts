import { isLikelyMicroMonsta } from '../../core';

// Singleton MIDI access + chosen input/output. Browser-specific because
// Web MIDI lives on `navigator`. Platform-neutral helpers (identity parsing,
// name matching) live in core/midi/identity.ts.

let access: MIDIAccess | null = null;
let chosenOutput: MIDIOutput | null = null;
let chosenInput: MIDIInput | null = null;
let lastActivityAt: number | null = null;
let messageCount = 0;
let lastStatusByte: number | null = null;
const stateListeners = new Set<() => void>();
const activityListeners = new Set<() => void>();

function onAnyMessage(ev: Event) {
  const data = (ev as MIDIMessageEvent).data;
  if (data && data.length > 0) lastStatusByte = data[0];
  lastActivityAt = Date.now();
  messageCount += 1;
  activityListeners.forEach((cb) => cb());
}

export interface MidiPortInfo {
  id: string;
  name: string;
  manufacturer: string;
  state: 'connected' | 'disconnected';
}

export async function ensureMidiAccess(): Promise<MIDIAccess> {
  if (access) return access;
  if (!('requestMIDIAccess' in navigator)) {
    throw new Error('Web MIDI not supported in this browser. Try Chrome or Edge.');
  }
  access = await navigator.requestMIDIAccess({ sysex: true });
  // Plug/unplug fires onstatechange — propagate to UI subscribers.
  access.onstatechange = () => stateListeners.forEach((cb) => cb());
  return access;
}

/** Subscribe to plug/unplug events. Returns an unsubscribe function. */
export function onConnectionChange(cb: () => void): () => void {
  stateListeners.add(cb);
  return () => stateListeners.delete(cb);
}

/**
 * Subscribe to ANY incoming MIDI message on the currently-selected input.
 * Useful as a passive verification: if the device sends anything (note, CC,
 * clock, NRPN echo) we know two-way communication works without relying on
 * a vendor-specific identity protocol.
 */
export function onMidiActivity(cb: () => void): () => void {
  activityListeners.add(cb);
  return () => activityListeners.delete(cb);
}

export function getLastActivityAt(): number | null {
  return lastActivityAt;
}

export function getMessageCount(): number {
  return messageCount;
}

/** Friendly label for the last message's status byte (Note On, CC, etc.). */
export function describeLastStatusByte(): string {
  if (lastStatusByte === null) return '';
  const status = lastStatusByte & 0xF0;
  if (status === 0x90) return 'Note On';
  if (status === 0x80) return 'Note Off';
  if (status === 0xB0) return 'Control Change';
  if (status === 0xC0) return 'Program Change';
  if (status === 0xD0) return 'Channel Pressure';
  if (status === 0xE0) return 'Pitch Bend';
  if (lastStatusByte === 0xF0) return 'SysEx';
  if (lastStatusByte === 0xF8) return 'Clock';
  if (lastStatusByte === 0xFA) return 'Start';
  if (lastStatusByte === 0xFC) return 'Stop';
  if (lastStatusByte === 0xFE) return 'Active Sensing';
  return `0x${lastStatusByte.toString(16).toUpperCase()}`;
}

function describe(p: MIDIPort): MidiPortInfo {
  return {
    id: p.id,
    name: p.name ?? 'unnamed',
    manufacturer: p.manufacturer ?? '',
    state: p.state,
  };
}

export async function listOutputs(): Promise<MidiPortInfo[]> {
  const a = await ensureMidiAccess();
  return Array.from(a.outputs.values()).map(describe);
}

export async function listInputs(): Promise<MidiPortInfo[]> {
  const a = await ensureMidiAccess();
  return Array.from(a.inputs.values()).map(describe);
}

export async function selectOutput(id: string): Promise<MIDIOutput> {
  const a = await ensureMidiAccess();
  const out = a.outputs.get(id);
  if (!out) throw new Error(`MIDI output ${id} not found`);
  chosenOutput = out;
  return out;
}

export async function selectInput(id: string): Promise<MIDIInput> {
  const a = await ensureMidiAccess();
  if (chosenInput) {
    chosenInput.removeEventListener('midimessage', onAnyMessage);
    chosenInput.onmidimessage = null;
  }
  const inp = a.inputs.get(id);
  if (!inp) throw new Error(`MIDI input ${id} not found`);
  chosenInput = inp;
  // Inputs are 'closed' by default — attaching a listener is *supposed* to
  // imply open(), but Chrome has been inconsistent. Belt and braces:
  // explicit open + both listener mechanisms.
  await inp.open();
  inp.addEventListener('midimessage', onAnyMessage);
  inp.onmidimessage = onAnyMessage;
  return inp;
}

export function getOutput(): MIDIOutput | null { return chosenOutput; }
export function getInput(): MIDIInput | null { return chosenInput; }

/**
 * Auto-pair: pick the first output and input whose name matches the predicate
 * (defaults to "MicroMonsta"). Returns whichever it found. Useful on app
 * mount to skip the dropdown step when the device is already plugged in.
 */
export async function autoSelectMicroMonsta(): Promise<{
  output: MidiPortInfo | null;
  input: MidiPortInfo | null;
}> {
  const a = await ensureMidiAccess();
  const output = Array.from(a.outputs.values()).find((o) => isLikelyMicroMonsta(o.name)) ?? null;
  const input = Array.from(a.inputs.values()).find((i) => isLikelyMicroMonsta(i.name)) ?? null;
  if (output) chosenOutput = output;
  if (input) await selectInput(input.id); // attaches the activity listener
  return { output: output ? describe(output) : null, input: input ? describe(input) : null };
}
