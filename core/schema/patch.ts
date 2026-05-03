import { z } from 'zod';

// ── Vocabularies ─────────────────────────────────────────────────────────────
// Kept small and human-readable so the LLM emits stable values and a learner
// can recognise them. Anything finer-grained becomes a 0..127 number.

export const NOTE_NAMES = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
] as const;

export const OSC_WAVEFORMS = [
  'sine', 'triangle', 'saw', 'square', 'pulse', 'noise', 'wavetable',
] as const;

export const LFO_WAVEFORMS = [
  'sine', 'triangle', 'saw', 'square', 'random', 'sample_hold',
] as const;

export const FILTER_TYPES = ['LP24', 'LP12', 'HP', 'BP', 'NOTCH'] as const;

// MM2 patch categories — also displayed on the device. Order matters: the
// index is the literal byte value the synth stores at packet offset 16.
export const PATCH_CATEGORIES = [
  'Bass', 'Lead', 'Pad', 'Keys', 'Organ', 'String', 'Brass', 'Percussion',
  'Drone', 'Noise', 'SFX', 'Arp', 'Misc', 'User1', 'User2', 'User3',
] as const;

// Targets the user-facing M hardware knob can be assigned to. Names match
// the encoder's KNOB_TARGET map.
//
// F and Q are LOCKED — F always maps to filter cutoff, Q always to filter
// resonance. This is non-negotiable: muscle memory ("F is the filter knob,
// Q is the resonance") must work the same on every patch.
//
// Only M is patch-specific. The LLM picks the most expressive control to
// surface, e.g. shape3 for wavetable scanning, filter_env for plucks.
export const KNOB_TARGETS = [
  'system', 'mod_knob', 'tempo', 'volume', 'pan', 'glide',
  'shape1', 'tune1', 'shape2', 'tune2', 'shape3', 'tune3',
  'mix1', 'mix2', 'mix3', 'noise',
  'cutoff', 'resonance', 'filter_env', 'filter_fm', 'drive',
  'attack1', 'decay1', 'sustain1', 'release1',
  'attack2', 'decay2', 'sustain2', 'release2',
] as const;

export const MOD_SOURCES = [
  'lfo1', 'lfo2', 'env_amp', 'env_filter', 'velocity',
  'mod_wheel', 'aftertouch', 'keytrack',
] as const;

export const MOD_DESTS = [
  'pitch', 'cutoff', 'resonance', 'amp', 'pan',
  'osc1_level', 'osc2_level', 'osc3_level',
  'fm_index', 'fm_ratio',
  'lfo1_rate', 'lfo2_rate',
] as const;

// ── Range helpers ────────────────────────────────────────────────────────────
// MIDI-style 0..127 for most params; bipolar ±64 for amounts; ratios live on
// a musically meaningful float scale.

const u7 = z.number().int().min(0).max(127);              // unsigned 7-bit
const bip = z.number().int().min(-64).max(63);            // bipolar mod amount
const semis = z.number().int().min(-24).max(24);          // octave-ish tuning
const cents = z.number().int().min(-50).max(50);          // fine tune
const fmRatio = z.number().min(0).max(32);                // C:M ratio
const bool = z.boolean();

// ── Sub-schemas ──────────────────────────────────────────────────────────────

export const OscillatorSchema = z.object({
  id: z.number().int().min(1).max(3),
  waveform: z.enum(OSC_WAVEFORMS),
  level: u7,
  tuning_semitones: semis,
  fine_cents: cents,
  // FM is per-osc on MM2: ratio is musical (1:1 = harmonic, 2:1 = octave up,
  // non-integer ratios = inharmonic / metallic). Index controls modulation
  // depth, i.e. how bright/aggressive the FM gets.
  fm_ratio: fmRatio,
  fm_index: u7,
  pulse_width: u7.optional(),                              // only meaningful for pulse/square
});

export const FilterSchema = z.object({
  type: z.enum(FILTER_TYPES),
  cutoff: u7,
  resonance: u7,
  env_amount: bip,                                          // filter env -> cutoff
  keytrack: u7,                                             // 0=off, 64=neutral, 127=full
  drive: u7,
});

export const ADSRSchema = z.object({
  attack: u7,
  decay: u7,
  sustain: u7,
  release: u7,
});

export const LFOSchema = z.object({
  id: z.number().int().min(1).max(2),
  waveform: z.enum(LFO_WAVEFORMS),
  rate: u7,
  depth: u7,
  sync: bool,                                               // tempo-synced?
  fade_in: u7,
});

export const ModSlotSchema = z.object({
  source: z.enum(MOD_SOURCES),
  destination: z.enum(MOD_DESTS),
  amount: bip,
});

export const PerformanceSchema = z.object({
  glide: u7,
  volume: u7,
  pan: bip,
  voice_mode: z.enum(['mono', 'poly', 'unison']),
  unison_detune: u7,
});

// ── Top-level Patch ──────────────────────────────────────────────────────────

export const PatchSchema = z.object({
  name: z.string().min(1).max(32),
  // Project default: G — keeps everything tonally anchored unless the user
  // explicitly asks for another root.
  root_note: z.enum(NOTE_NAMES).default('G'),
  // Category byte the MM2 displays/stores at packet offset 16. Defaults to
  // "Misc" so unset/legacy patches still fly. The LLM can override per prompt.
  category: z.enum(PATCH_CATEGORIES).default('Misc'),
  oscillators: z.array(OscillatorSchema).min(1).max(3),
  filter: FilterSchema,
  envelopes: z.object({
    amp: ADSRSchema,
    filter: ADSRSchema,
  }),
  lfos: z.array(LFOSchema).min(1).max(2),
  mod_matrix: z.array(ModSlotSchema).max(8),
  performance: PerformanceSchema,
  // Hardware knob M assignment. F and Q are LOCKED to cutoff/resonance at
  // the encoder (not in this schema) — only M varies per patch.
  knob_m: z.enum(KNOB_TARGETS).default('mod_knob'),
  notes: z.string().max(280).optional(),                    // free-form designer note
});

export type Patch = z.infer<typeof PatchSchema>;
export type Oscillator = z.infer<typeof OscillatorSchema>;
export type Filter = z.infer<typeof FilterSchema>;
export type ADSR = z.infer<typeof ADSRSchema>;
export type LFO = z.infer<typeof LFOSchema>;
export type ModSlot = z.infer<typeof ModSlotSchema>;
export type Performance = z.infer<typeof PerformanceSchema>;

// ── Default / "init" patch ───────────────────────────────────────────────────
// Sensible neutral starting point. Anything the LLM fails to provide gets
// merged onto this so the system never returns a malformed patch.

export const DEFAULT_PATCH: Patch = {
  name: 'Init',
  root_note: 'G',
  category: 'Misc',
  oscillators: [
    { id: 1, waveform: 'saw',      level: 100, tuning_semitones: 0,  fine_cents: 0, fm_ratio: 1, fm_index: 0 },
    { id: 2, waveform: 'square',   level:  60, tuning_semitones: -12, fine_cents: 3, fm_ratio: 1, fm_index: 0 },
    { id: 3, waveform: 'triangle', level:   0, tuning_semitones: 0,  fine_cents: 0, fm_ratio: 2, fm_index: 0 },
  ],
  filter: { type: 'LP24', cutoff: 80, resonance: 20, env_amount: 24, keytrack: 64, drive: 0 },
  envelopes: {
    amp:    { attack: 4,  decay: 60, sustain: 100, release: 40 },
    filter: { attack: 2,  decay: 70, sustain:  40, release: 30 },
  },
  lfos: [
    { id: 1, waveform: 'sine',     rate: 48, depth: 16, sync: false, fade_in: 0 },
    { id: 2, waveform: 'triangle', rate: 32, depth:  0, sync: false, fade_in: 0 },
  ],
  mod_matrix: [
    { source: 'lfo1',     destination: 'pitch',  amount:  4 },
    { source: 'velocity', destination: 'cutoff', amount: 20 },
  ],
  performance: { glide: 0, volume: 100, pan: 0, voice_mode: 'poly', unison_detune: 0 },
  knob_m: 'mod_knob',
  notes: 'Neutral starting patch.',
};
