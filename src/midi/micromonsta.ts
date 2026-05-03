import {
  buildIdentityRequest,
  encodeProgram,
  formatVersion,
  isValidProgram,
  MM2_PROGRAM_LENGTH,
  parseIdentityReply,
  type Patch,
} from '../../core';
import { getInput, getOutput } from './webmidi';

// ──────────────────────────────────────────────────────────────────────────────
// MicroMonsta 2 patch transmission
//
// Two paths:
//   1. SysEx program dump (preferred) — 176-byte packet built by program.ts.
//      Atomic: the whole patch lands on the device in one message.
//   2. NRPN per-parameter (live edits) — placeholder map for future work.
//
// The SysEx packet shape was reverse-engineered from observable protocol
// constants (Audiothingies manufacturer ID, dump length, name field). The
// per-parameter offsets in program.ts should be cross-checked against the
// official MM2 MIDI Implementation Chart before relying on hardware behaviour.
// ──────────────────────────────────────────────────────────────────────────────

const MM2_MIDI_CHANNEL = 0; // 0..15

interface NrpnTarget {
  msb: number;
  lsb: number;
}

// Live-edit NRPN map. Empty until the device's NRPN numbers are confirmed.
const NRPN_MAP: Record<string, NrpnTarget | null> = {
  'filter.cutoff': null,
  'filter.resonance': null,
  'envelopes.amp.attack': null,
  'envelopes.amp.decay': null,
  'envelopes.amp.sustain': null,
  'envelopes.amp.release': null,
  'performance.glide': null,
  'performance.volume': null,
};

function bipolarTo7bit(v: number): number {
  return Math.max(0, Math.min(127, v + 64));
}

function flatten(patch: Patch): Record<string, number> {
  return {
    'filter.cutoff': patch.filter.cutoff,
    'filter.resonance': patch.filter.resonance,
    'envelopes.amp.attack': patch.envelopes.amp.attack,
    'envelopes.amp.decay': patch.envelopes.amp.decay,
    'envelopes.amp.sustain': patch.envelopes.amp.sustain,
    'envelopes.amp.release': patch.envelopes.amp.release,
    'performance.glide': patch.performance.glide,
    'performance.volume': patch.performance.volume,
    'filter.env_amount': bipolarTo7bit(patch.filter.env_amount),
  };
}

function nrpnMessages(channel: number, target: NrpnTarget, value: number): number[][] {
  const status = 0xb0 | (channel & 0x0f);
  return [
    [status, 99, target.msb],
    [status, 98, target.lsb],
    [status, 6, value & 0x7f],
  ];
}

export interface SendReport {
  mode: 'sysex' | 'nrpn';
  bytes?: number;
  sent: string[];
  skipped: string[];
  outputName: string;
}

/**
 * Send the patch as a single SysEx program dump. This is the primary path —
 * atomic, no parameter-by-parameter mapping needed at the call site.
 */
export async function sendPatchAsSysEx(patch: Patch): Promise<SendReport> {
  const out = getOutput();
  if (!out) throw new Error('No MIDI output selected. Pick one in the MIDI panel first.');

  const packet = encodeProgram(patch);
  if (!isValidProgram(packet)) {
    throw new Error(`Encoded packet failed sanity check (length ${packet.length}).`);
  }
  out.send(Array.from(packet));
  return {
    mode: 'sysex',
    bytes: MM2_PROGRAM_LENGTH,
    sent: ['program-dump'],
    skipped: [],
    outputName: out.name ?? 'unknown',
  };
}

/**
 * Live-edit fallback: send each known parameter as an NRPN triplet. Most
 * entries are currently `null` (unverified) and will be reported as skipped.
 */
export async function sendPatchAsNRPN(patch: Patch): Promise<SendReport> {
  const out = getOutput();
  if (!out) throw new Error('No MIDI output selected. Pick one in the MIDI panel first.');

  const flat = flatten(patch);
  const sent: string[] = [];
  const skipped: string[] = [];
  for (const [path, value] of Object.entries(flat)) {
    const target = NRPN_MAP[path];
    if (!target) { skipped.push(path); continue; }
    for (const msg of nrpnMessages(MM2_MIDI_CHANNEL, target, value)) out.send(msg);
    sent.push(path);
  }
  return { mode: 'nrpn', sent, skipped, outputName: out.name ?? 'unknown' };
}

/** Default send path — SysEx. Kept as a stable name for the UI. */
export async function sendPatchToMicroMonsta(patch: Patch): Promise<SendReport> {
  return sendPatchAsSysEx(patch);
}

// ── Identity probe ───────────────────────────────────────────────────────────
// Sends a Universal Identity Request and waits up to `timeoutMs` for a reply
// whose manufacturer ID matches Audiothingies (00 21 22). If that reply
// arrives, we know the MM2 is on the other end and listening — i.e. the
// connection is real, not just a name match.

export interface PingResult {
  verified: boolean;
  /** Decimal-joined version bytes from the reply (e.g. "1.2.0.0"). */
  firmware?: string;
  /** Reason the ping didn't complete (no input, timeout, etc.). */
  reason?: string;
}

export async function pingMicroMonsta(timeoutMs = 800): Promise<PingResult> {
  const out = getOutput();
  const inp = getInput();
  if (!out) return { verified: false, reason: 'no MIDI output selected' };
  if (!inp) return { verified: false, reason: 'no MIDI input selected — cannot listen for reply' };

  return new Promise<PingResult>((resolve) => {
    const onMsg = (e: Event) => {
      const data = (e as MIDIMessageEvent).data;
      if (!data || data.length < 4) return;

      // Best case: Universal Identity Reply gives us version bytes.
      const reply = parseIdentityReply(data);
      if (reply?.isAudiothingies) {
        cleanup();
        resolve({ verified: true, firmware: formatVersion(reply.version) });
        return;
      }

      // Fallback: any SysEx whose first 4 bytes are the Audiothingies prefix
      // (F0 00 21 22) — proves the device is on the bus and replying. Some
      // firmware revisions send vendor-specific frames instead of (or in
      // addition to) the universal reply.
      if (data[0] === 0xF0 && data[1] === 0x00 && data[2] === 0x21 && data[3] === 0x22) {
        cleanup();
        resolve({ verified: true });
        return;
      }
    };
    const cleanup = () => {
      inp.removeEventListener('midimessage', onMsg);
      clearTimeout(timer);
    };
    inp.addEventListener('midimessage', onMsg);
    out.send(buildIdentityRequest());
    const timer = setTimeout(() => {
      cleanup();
      resolve({ verified: false, reason: `no Audiothingies reply within ${timeoutMs}ms` });
    }, timeoutMs);
  });
}
