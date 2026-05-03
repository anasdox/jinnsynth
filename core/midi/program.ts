// MicroMonsta 2 — SysEx program packet encoder
// ────────────────────────────────────────────────────────────────────────────
// Packet shape (176 bytes total):
//   [0]      0xF0                                       SysEx start
//   [1..3]   0x00 0x21 0x22                             Audiothingies manufacturer ID
//   [4..7]   0x4D 0x02 0x03 0x10                        device + edit-buffer command
//   [8..15]  ASCII name (8 chars, space-padded, 7-bit)
//   [16]     category byte (see MM2_CATEGORIES)
//   [17..174] parameter values (mostly 7-bit; some "long" pairs spanning 2
//              bytes as MSB then LSB)
//   [175]    0xF7                                       SysEx end
//
// Sources of truth, in order of authority:
//   1. The **official MicroMonsta 2 Manual** (firmware v2.6) — confirms the
//      naming, filter types, mod source/destination tables, LFO modes,
//      envelope wiring (ENV1=VCA, ENV2=Filter, ENV3=free), 3 LFOs,
//      10 mod-matrix slots, and the 8 filter types. NRPN map is not in the
//      manual — "documentation will be released separately when ready" (§7.2).
//   2. The **MonstaGuru editor bundle** (monstaguru.com/editor) — supplies
//      the byte-level offsets and NRPN numbers that the manual omits, and is
//      a live working editor against real hardware. Every value-table the
//      manual lists matches MonstaGuru's tables exactly, which validates the
//      bundle as a trustworthy source for the byte layout too.
// Header sub-command 0x10 = "send to edit buffer" (immediate audition).

import type { Patch } from '../schema/patch';
import {
  ARP_SPEEDS,
  ARP_STEPS,
  ARP_STYLES,
  OSC_WAVEFORMS,
  type Oscillator,
} from '../schema/patch';

export const MM2_HEADER = [0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, 0x03, 0x10] as const;
export const MM2_END = 0xF7;
export const MM2_PROGRAM_LENGTH = 176;
export const MM2_NAME_OFFSET = 8;
export const MM2_NAME_LENGTH = 8;
export const MM2_CATEGORY_OFFSET = 16;

/** MM2 patch categories — order matches the device UI; index = byte value. */
export const MM2_CATEGORIES = [
  'Bass', 'Lead', 'Pad', 'Keys', 'Organ', 'String', 'Brass', 'Percussion',
  'Drone', 'Noise', 'SFX', 'Arp', 'Misc', 'User1', 'User2', 'User3',
] as const;
export type MM2Category = (typeof MM2_CATEGORIES)[number];

export function categoryToByte(c: MM2Category | string | undefined): number {
  if (!c) return 12; // Misc
  const i = MM2_CATEGORIES.indexOf(c as MM2Category);
  return i >= 0 ? i : 12;
}

/**
 * Hardware-knob assignment targets — byte values for the F, Q and M knob
 * slots. Names mirror MonstaGuru's `j` lookup table.
 *
 * Policy:
 *   F is **locked** to cutoff (filter frequency).
 *   Q is **locked** to resonance.
 *   M is patch-specific — set via Patch.knob_m, defaults to mod_knob.
 *
 * Locking F and Q means muscle memory ("F controls the filter, Q is the
 * resonance") works on every patch we emit, regardless of what the LLM
 * decides for that patch. The MM2 init template leaves all three at
 * "system" (= unmapped); we override unconditionally.
 */
export const KNOB_TARGET = {
  system: 0, mod_knob: 1, tempo: 2, volume: 3, pan: 4, glide: 5,
  shape1: 6, tune1: 7, shape2: 8, tune2: 9, shape3: 10, tune3: 11,
  mix1: 12, mix2: 13, mix3: 14, noise: 15,
  cutoff: 16, resonance: 17, filter_env: 18, filter_fm: 19, drive: 20,
  attack1: 21, decay1: 22, sustain1: 23, release1: 24,
  attack2: 25, decay2: 26, sustain2: 27, release2: 28,
} as const;
export type KnobTarget = keyof typeof KNOB_TARGET;

export const DEFAULT_KNOB_M: KnobTarget = 'mod_knob';

/**
 * Init-patch byte template — extracted from the MonstaGuru editor bundle
 * (`ce` constant). This is the device's "INIT" preset, fully populated with
 * sensible defaults for every parameter the MM2 reads. We use this as the
 * starting buffer so any parameter we don't explicitly override still has a
 * working value (cutoff that lets sound through, ADSRs that aren't all zero,
 * osc mix levels that aren't muted, etc.).
 *
 * Without this template, an "empty" 176-byte buffer with cutoff=0 and zero
 * envelopes produces literal silence on the device.
 */
export const MM2_INIT_PATCH_BYTES: Readonly<Uint8Array> = new Uint8Array([
  240, 0, 33, 34, 77, 2, 3, 16, 73, 78, 73, 84, 32, 32, 32, 32,
  13, 0, 0, 0, 0, 0, 0, 0, 67, 0, 80, 24, 24, 24, 0, 62,
  2, 0, 0, 6, 0, 64, 64, 6, 0, 64, 59, 10, 0, 52, 64, 127,
  0, 0, 0, 1, 127, 0, 1, 0, 0, 0, 0, 0, 0, 127, 0, 42,
  64, 32, 32, 42, 64, 32, 32, 0, 0, 64, 3, 0, 0, 48, 0, 0,
  0, 48, 0, 21, 1, 1, 8, 0, 0, 1, 0, 0, 0, 1, 0, 0,
  0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0,
  0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0,
  0, 0, 1, 0, 0, 84, 48, 0, 42, 42, 0, 0, 64, 7, 0, 0,
  0, 0, 0, 0, 0, 0, 3, 3, 0, 3, 0, 0, 0, 0, 15, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 247,
]);

/** Description of a single parameter slot in the program packet. */
export interface MM2Param {
  /** Short MM2 key (matches device docs). */
  key: string;
  /** Byte offset inside the 176-byte packet. */
  offset: number;
  /** True when the value spans 2 bytes (MSB then LSB, 7 bits each). */
  long?: boolean;
  /** Lowest byte value the device will accept. */
  min?: number;
  /** Highest byte value the device will accept. */
  max?: number;
  /** Raw byte value that represents "0" for bipolar params (typically 64). */
  centre?: number;
  /** Default byte value if we don't have a Patch field for it. */
  default?: number;
}

/**
 * Parameter map. Keys mirror MonstaGuru's device codes; offsets are byte
 * positions in the 176-byte program packet. Long params span two 7-bit
 * bytes (MSB at offset, LSB at offset+1, decoded as `(msb<<7)|lsb`).
 *
 * `centre` is added to the user value before write — used for bipolar params
 * (e.g. filter env amount: user -99..+99, byte 29..227 with centre 128).
 */
export const MM2_PARAMS: Record<string, MM2Param> = {
  // ── Performance / global / hardware knob assignments
  knf: { key: 'knf', offset: 17, min: 0, max: 100, default: 16 }, // F knob target
  knq: { key: 'knq', offset: 18, min: 0, max: 100, default: 17 }, // Q knob target
  knm: { key: 'knm', offset: 19, min: 0, max: 100, default: 1 },  // M knob target
  mix: { key: 'mix', offset: 24, min: 40, max: 88, centre: 64, default: 64 },
  vde: { key: 'vde', offset: 27, min: 0, max: 127, default: 24 },
  ode: { key: 'ode', offset: 28, min: 0, max: 127, default: 24 },
  gld: { key: 'gld', offset: 30, min: 0, max: 127, default: 0 },

  // ── Oscillators 1..3 (algorithm, shape, coarse, fine)
  o1a: { key: 'o1a', offset: 35, min: 0, max: 19, default: 6 },
  o1s: { key: 'o1s', offset: 36, min: 0, max: 127, default: 0 },
  o1c: { key: 'o1c', offset: 37, min: 40, max: 76, centre: 64 },
  o1f: { key: 'o1f', offset: 38, min: 39, max: 89, centre: 64 },
  o2a: { key: 'o2a', offset: 39, min: 0, max: 19, default: 6 },
  o2s: { key: 'o2s', offset: 40, min: 0, max: 127, default: 0 },
  o2c: { key: 'o2c', offset: 41, min: 40, max: 76, centre: 64 },
  o2f: { key: 'o2f', offset: 42, min: 39, max: 89, centre: 64 },
  o3a: { key: 'o3a', offset: 43, min: 0, max: 19, default: 6 },
  o3s: { key: 'o3s', offset: 44, min: 0, max: 127, default: 0 },
  o3c: { key: 'o3c', offset: 45, min: 40, max: 76, centre: 64 },
  o3f: { key: 'o3f', offset: 46, min: 39, max: 89, centre: 64 },

  // ── Mix levels + noise source
  mx1: { key: 'mx1', offset: 47, min: 0, max: 127, default: 127 },
  mx2: { key: 'mx2', offset: 48, min: 0, max: 127, default: 0 },
  mx3: { key: 'mx3', offset: 49, min: 0, max: 127, default: 0 },
  nze: { key: 'nze', offset: 50, min: 0, max: 127, default: 0 },

  // ── Filter
  cut: { key: 'cut', offset: 51, long: true, min: 0, max: 255, default: 255 },
  res: { key: 'res', offset: 53, min: 0, max: 127, default: 0 },
  fen: { key: 'fen', offset: 54, long: true, min: 29, max: 227, centre: 128, default: 128 },
  fkb: { key: 'fkb', offset: 56, min: 0, max: 100, default: 0 },
  ffm: { key: 'ffm', offset: 57, min: 0, max: 127, default: 0 },
  drv: { key: 'drv', offset: 58, min: 0, max: 127, default: 0 },
  fty: { key: 'fty', offset: 150, min: 0, max: 7, default: 0 },

  // ── Envelope 1 (amp) and 2 (filter) — env 3 is mod, left at init
  e1a: { key: 'e1a', offset: 59, min: 0, max: 127 },
  e1d: { key: 'e1d', offset: 60, min: 0, max: 127 },
  e1s: { key: 'e1s', offset: 61, min: 0, max: 127 },
  e1r: { key: 'e1r', offset: 62, min: 0, max: 127 },
  e2a: { key: 'e2a', offset: 63, min: 0, max: 127 },
  e2d: { key: 'e2d', offset: 64, min: 0, max: 127 },
  e2s: { key: 'e2s', offset: 65, min: 0, max: 127 },
  e2r: { key: 'e2r', offset: 66, min: 0, max: 127 },

  // ── LFO 1 and 2 (LFO 3 left at init)
  l1w: { key: 'l1w', offset: 71, min: 0, max: 18 },
  l1s: { key: 'l1s', offset: 72, long: true, min: 0, max: 16383, default: 64 },
  l2w: { key: 'l2w', offset: 75, min: 0, max: 18 },
  l2s: { key: 'l2s', offset: 76, long: true, min: 0, max: 16383, default: 48 },

  // ── Mod-matrix slots 1..8 (source / dest / amount)
  m1s: { key: 'm1s', offset: 83, min: 0, max: 127 },
  m1d: { key: 'm1d', offset: 84, min: 0, max: 127 },
  m1a: { key: 'm1a', offset: 85, long: true, min: 29, max: 227, centre: 128, default: 128 },
  m2s: { key: 'm2s', offset: 87, min: 0, max: 127 },
  m2d: { key: 'm2d', offset: 88, min: 0, max: 127 },
  m2a: { key: 'm2a', offset: 89, long: true, min: 29, max: 227, centre: 128, default: 128 },
  m3s: { key: 'm3s', offset: 91, min: 0, max: 127 },
  m3d: { key: 'm3d', offset: 92, min: 0, max: 127 },
  m3a: { key: 'm3a', offset: 93, long: true, min: 29, max: 227, centre: 128, default: 128 },
  m4s: { key: 'm4s', offset: 95, min: 0, max: 127 },
  m4d: { key: 'm4d', offset: 96, min: 0, max: 127 },
  m4a: { key: 'm4a', offset: 97, long: true, min: 29, max: 227, centre: 128, default: 128 },
  m5s: { key: 'm5s', offset: 99, min: 0, max: 127 },
  m5d: { key: 'm5d', offset: 100, min: 0, max: 127 },
  m5a: { key: 'm5a', offset: 101, long: true, min: 29, max: 227, centre: 128, default: 128 },
  m6s: { key: 'm6s', offset: 103, min: 0, max: 127 },
  m6d: { key: 'm6d', offset: 104, min: 0, max: 127 },
  m6a: { key: 'm6a', offset: 105, long: true, min: 29, max: 227, centre: 128, default: 128 },
  m7s: { key: 'm7s', offset: 107, min: 0, max: 127 },
  m7d: { key: 'm7d', offset: 108, min: 0, max: 127 },
  m7a: { key: 'm7a', offset: 109, long: true, min: 29, max: 227, centre: 128, default: 128 },
  m8s: { key: 'm8s', offset: 111, min: 0, max: 127 },
  m8d: { key: 'm8d', offset: 112, min: 0, max: 127 },
  m8a: { key: 'm8a', offset: 113, long: true, min: 29, max: 227, centre: 128, default: 128 },

  // ── Arpeggiator (style/gate/speed at one offset block, latch/octs/length
  //    + 16 step values at another)
  ast: { key: 'ast', offset: 139, min: 0, max: 6 },          // style enum
  agl: { key: 'agl', offset: 140, min: 0, max: 127, default: 64 },
  asp: { key: 'asp', offset: 141, min: 0, max: 9 },          // speed enum (1/1..1/32)
  ala: { key: 'ala', offset: 156, min: 0, max: 1 },          // latch off/on
  aos: { key: 'aos', offset: 157, min: 0, max: 3 },          // octave spread (1..4 → 0..3)
  ale: { key: 'ale', offset: 158, min: 0, max: 15 },         // pattern length (1..16 → 0..15)
  a01: { key: 'a01', offset: 159, min: 0, max: 11 }, a02: { key: 'a02', offset: 160, min: 0, max: 11 },
  a03: { key: 'a03', offset: 161, min: 0, max: 11 }, a04: { key: 'a04', offset: 162, min: 0, max: 11 },
  a05: { key: 'a05', offset: 163, min: 0, max: 11 }, a06: { key: 'a06', offset: 164, min: 0, max: 11 },
  a07: { key: 'a07', offset: 165, min: 0, max: 11 }, a08: { key: 'a08', offset: 166, min: 0, max: 11 },
  a09: { key: 'a09', offset: 167, min: 0, max: 11 }, a10: { key: 'a10', offset: 168, min: 0, max: 11 },
  a11: { key: 'a11', offset: 169, min: 0, max: 11 }, a12: { key: 'a12', offset: 170, min: 0, max: 11 },
  a13: { key: 'a13', offset: 171, min: 0, max: 11 }, a14: { key: 'a14', offset: 172, min: 0, max: 11 },
  a15: { key: 'a15', offset: 173, min: 0, max: 11 }, a16: { key: 'a16', offset: 174, min: 0, max: 11 },
};

// ── Helpers ─────────────────────────────────────────────────────────────────

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

export function encodeName(name: string): number[] {
  const safe = (name || 'INIT').slice(0, MM2_NAME_LENGTH).padEnd(MM2_NAME_LENGTH, ' ');
  return Array.from(safe, (c) => c.charCodeAt(0) & 0x7F);
}

export function decodeName(packet: Uint8Array): string {
  return String.fromCharCode(
    ...packet.slice(MM2_NAME_OFFSET, MM2_NAME_OFFSET + MM2_NAME_LENGTH),
  ).trimEnd();
}

/**
 * Mutable copy of the MM2 init-patch bytes — the starting point for every
 * encoded program. Never returns a zero-filled buffer (which would produce
 * silence on the device); always begins from a known-working preset.
 */
export function buildEmptyProgram(): Uint8Array {
  return new Uint8Array(MM2_INIT_PATCH_BYTES);
}

/** Write one parameter into the packet, applying centre/min/max. */
function writeParam(packet: Uint8Array, p: MM2Param, value: number) {
  const raw = p.centre !== undefined ? value + p.centre : value;
  const lo = p.min ?? 0;
  const hi = p.max ?? (p.long ? 16383 : 127);
  const v = clamp(raw, lo, hi);
  if (p.long) {
    packet[p.offset]     = (v >> 7) & 0x7F;
    packet[p.offset + 1] = v & 0x7F;
  } else {
    packet[p.offset] = v & 0x7F;
  }
}

// ── Enum maps (high-level Patch values → MM2 byte values) ────────────────────
// All indices are positions in the corresponding lookup array used by the
// MonstaGuru editor:
//   ws/Rt = oscillator algorithm tables (per OSC slot)
//   Je    = LFO waveform table
//   Ps    = filter type table
//   B     = mod-matrix source table
//   T     = mod-matrix destination table

const WAVE_TO_ALGO: Record<(typeof OSC_WAVEFORMS)[number], number> = {
  sine: 0,         // Sine
  triangle: 4,     // Triangle to Saw — closest pure-triangle slot
  saw: 6,          // Sawtooth
  square: 11,      // Synced Square
  pulse: 10,       // Square to Pulse
  noise: 0,        // No osc-level noise; we set the global `nze` param instead
  wavetable: 12,   // FM Sine on OSC1, Wavetable 1 on OSC2/3 (same byte index)
};

const FILTER_TYPE_TO_BYTE: Record<string, number> = {
  LP24: 3, LP12: 1, HP: 4, BP: 5, NOTCH: 6,
};

const LFO_WAVE_TO_BYTE: Record<string, number> = {
  sine: 0, triangle: 1, saw: 2, square: 3, sample_hold: 4, random: 5,
};

const MOD_SOURCE_TO_BYTE: Record<string, number> = {
  lfo1: 18, lfo2: 24,
  env_amp: 12, env_filter: 14,
  velocity: 3, mod_wheel: 5, aftertouch: 4, keytrack: 1,
};

// Indices verified against the official MM2 manual v2.6, §6.8.5 "Modulation
// destinations" — same order/values as MonstaGuru's `T` table.
const MOD_DEST_TO_BYTE: Record<string, number> = {
  pitch: 1,         // Ptch (all OSCs)
  cutoff: 12,       // Cuto
  resonance: 13,    // Reso
  amp: 17,          // Vca
  pan: 18,
  osc1_level: 8,    // Mix1
  osc2_level: 9,    // Mix2
  osc3_level: 10,   // Mix3
  fm_index: 14,     // f.fm (Filter FM amount from OSC3) — closest available dest
  fm_ratio: 0,      // No native FM-ratio destination; leave at Off
  lfo1_rate: 31,    // Lfo1 speed
  lfo2_rate: 32,    // Lfo2 speed
};

function writeOscillator(packet: Uint8Array, osc: Oscillator) {
  const i = osc.id; // 1..3
  const algo = WAVE_TO_ALGO[osc.waveform] ?? 6;
  writeParam(packet, MM2_PARAMS[`o${i}a`], algo);
  writeParam(packet, MM2_PARAMS[`o${i}s`], osc.pulse_width ?? 0);
  // Patch tuning_semitones is -24..24, MM2 coarse range is -24..+12 (40..76 with
  // centre 64); writeParam clamps anything out of range.
  writeParam(packet, MM2_PARAMS[`o${i}c`], osc.tuning_semitones);
  // Patch fine_cents is -50..50, MM2 fine is -25..+25 (39..89 with centre 64);
  // map our cents linearly into the device's narrower range.
  const fineByte = Math.round((osc.fine_cents / 50) * 25);
  writeParam(packet, MM2_PARAMS[`o${i}f`], fineByte);
}

/**
 * Build a 176-byte MicroMonsta 2 SysEx program packet for the given Patch.
 *
 * Starts from MM2_INIT_PATCH_BYTES (a working init preset) and overrides the
 * subset of params we know how to map. Unmapped params keep their init
 * defaults — guaranteeing audible output even before we cover every slot.
 */
export function encodeProgram(patch: Patch): Uint8Array {
  const packet = buildEmptyProgram();

  // Name
  for (const [i, b] of encodeName(patch.name).entries()) {
    packet[MM2_NAME_OFFSET + i] = b;
  }
  // Category byte (offset 16) drives the MM2's category display.
  packet[MM2_CATEGORY_OFFSET] = categoryToByte(patch.category);

  // ── Performance ────────────────────────────────────────────────────────
  // Patch.performance.volume is 0..127; MM2 mix is -24..+24 around centre.
  const mixUserValue = Math.round((patch.performance.volume / 127) * 48) - 24;
  writeParam(packet, MM2_PARAMS.mix, mixUserValue);
  writeParam(packet, MM2_PARAMS.gld, patch.performance.glide);
  writeParam(packet, MM2_PARAMS.vde, patch.performance.unison_detune);

  // ── Hardware knobs F / Q / M — always mapped on every patch.
  //    F and Q are LOCKED (filter cutoff / resonance) so muscle memory
  //    works regardless of patch. Only M varies per patch.
  writeParam(packet, MM2_PARAMS.knf, KNOB_TARGET.cutoff);
  writeParam(packet, MM2_PARAMS.knq, KNOB_TARGET.resonance);
  const mTarget = (patch.knob_m ?? DEFAULT_KNOB_M) as KnobTarget;
  writeParam(packet, MM2_PARAMS.knm, KNOB_TARGET[mTarget] ?? KNOB_TARGET.mod_knob);

  // ── Oscillators (algo, shape, tuning, mix level) ───────────────────────
  let noiseLevel = 0;
  for (const osc of patch.oscillators) {
    writeOscillator(packet, osc);
    if (osc.waveform === 'noise') noiseLevel = Math.max(noiseLevel, osc.level);
    const mixKey = `mx${osc.id}` as 'mx1' | 'mx2' | 'mx3';
    writeParam(packet, MM2_PARAMS[mixKey], osc.level);
  }
  if (noiseLevel) writeParam(packet, MM2_PARAMS.nze, noiseLevel);

  // ── Filter ─────────────────────────────────────────────────────────────
  writeParam(packet, MM2_PARAMS.fty, FILTER_TYPE_TO_BYTE[patch.filter.type] ?? 3);
  // cut is 14-bit, range 0..255. Our cutoff is 0..127 — double it.
  writeParam(packet, MM2_PARAMS.cut, Math.min(255, patch.filter.cutoff * 2));
  writeParam(packet, MM2_PARAMS.res, patch.filter.resonance);
  // fen is bipolar (centre 128, range 29..227). Our env_amount is -64..63.
  writeParam(packet, MM2_PARAMS.fen, patch.filter.env_amount);
  // Our keytrack is 0..127; MM2 fkb is 0..100.
  writeParam(packet, MM2_PARAMS.fkb, Math.round((patch.filter.keytrack * 100) / 127));
  writeParam(packet, MM2_PARAMS.drv, patch.filter.drive);

  // ── Envelopes (env1 = amp, env2 = filter; env3 stays at init) ──────────
  writeParam(packet, MM2_PARAMS.e1a, patch.envelopes.amp.attack);
  writeParam(packet, MM2_PARAMS.e1d, patch.envelopes.amp.decay);
  writeParam(packet, MM2_PARAMS.e1s, patch.envelopes.amp.sustain);
  writeParam(packet, MM2_PARAMS.e1r, patch.envelopes.amp.release);
  writeParam(packet, MM2_PARAMS.e2a, patch.envelopes.filter.attack);
  writeParam(packet, MM2_PARAMS.e2d, patch.envelopes.filter.decay);
  writeParam(packet, MM2_PARAMS.e2s, patch.envelopes.filter.sustain);
  writeParam(packet, MM2_PARAMS.e2r, patch.envelopes.filter.release);

  // ── LFOs 1 and 2 (waveform + speed) ────────────────────────────────────
  patch.lfos.slice(0, 2).forEach((lfo, idx) => {
    const wKey = (idx === 0 ? 'l1w' : 'l2w') as 'l1w' | 'l2w';
    const sKey = (idx === 0 ? 'l1s' : 'l2s') as 'l1s' | 'l2s';
    writeParam(packet, MM2_PARAMS[wKey], LFO_WAVE_TO_BYTE[lfo.waveform] ?? 0);
    // LFO speed is enum-indexed in Ne; without a verified map we write our
    // 0..127 rate directly into the long value for a free-running speed.
    writeParam(packet, MM2_PARAMS[sKey], lfo.rate);
  });

  // ── Mod matrix slots 1..8 ──────────────────────────────────────────────
  patch.mod_matrix.slice(0, 8).forEach((slot, idx) => {
    const i = idx + 1;
    writeParam(packet, MM2_PARAMS[`m${i}s`], MOD_SOURCE_TO_BYTE[slot.source] ?? 0);
    writeParam(packet, MM2_PARAMS[`m${i}d`], MOD_DEST_TO_BYTE[slot.destination] ?? 0);
    // amount: bipolar (-64..63), byte = amount + centre(128)
    writeParam(packet, MM2_PARAMS[`m${i}a`], slot.amount);
  });

  // ── Arpeggiator (only if the LLM included a block) ─────────────────────
  // Each enum is in device byte order, so indexOf gives us the byte value.
  if (patch.arpeggiator) {
    const a = patch.arpeggiator;
    writeParam(packet, MM2_PARAMS.ast, ARP_STYLES.indexOf(a.style));
    writeParam(packet, MM2_PARAMS.agl, a.gate);
    writeParam(packet, MM2_PARAMS.asp, ARP_SPEEDS.indexOf(a.speed));
    writeParam(packet, MM2_PARAMS.ala, a.latch ? 1 : 0);
    writeParam(packet, MM2_PARAMS.aos, a.octaves - 1);            // user 1..4 → byte 0..3
    writeParam(packet, MM2_PARAMS.ale, a.pattern_length - 1);     // user 1..16 → byte 0..15
    a.steps.slice(0, 16).forEach((step, idx) => {
      const key = `a${(idx + 1).toString().padStart(2, '0')}`;
      writeParam(packet, MM2_PARAMS[key], ARP_STEPS.indexOf(step));
    });
  }

  return packet;
}

/** Quick sanity check — useful in tests and at load time. */
export function isValidProgram(packet: Uint8Array): boolean {
  if (packet.length !== MM2_PROGRAM_LENGTH) return false;
  for (let i = 0; i < MM2_HEADER.length; i++) {
    if (packet[i] !== MM2_HEADER[i]) return false;
  }
  return packet[MM2_PROGRAM_LENGTH - 1] === MM2_END;
}
