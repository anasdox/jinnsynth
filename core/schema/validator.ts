import { DEFAULT_PATCH, PatchSchema, type Patch } from './patch';

// ── Deep merge: fills missing keys from defaults so a half-formed LLM blob
// still parses. We don't merge arrays — those are taken whole from the input
// (or fall back to defaults entirely) because partially merging oscillators
// across positions would scramble the sound.

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) return (patch ?? base) as T;
  const out: Record<string, unknown> = { ...base };
  for (const k of Object.keys(patch)) {
    const bv = (base as Record<string, unknown>)[k];
    const pv = patch[k];
    out[k] = isPlainObject(bv) && isPlainObject(pv) ? deepMerge(bv, pv) : pv;
  }
  return out as T;
}

// ── Clamp helpers — Zod will already reject out-of-range values, but the LLM
// often returns "close" numbers (e.g. 130, -70). We coerce before validation
// to be forgiving rather than failing the whole generation.

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));

function coerce(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const p: Record<string, unknown> = { ...raw };

  // Name is mandatory. Trim it, cap to 32 chars, and fall back if blank —
  // never let an empty/whitespace string reach Zod (it would fail validation
  // and we'd lose every other parameter the LLM produced).
  const rawName = typeof p.name === 'string' ? p.name.trim() : '';
  p.name = (rawName || 'Untitled Patch').slice(0, 32);

  const oscs = (p.oscillators as Array<Record<string, unknown>> | undefined) ?? [];
  p.oscillators = oscs.map((o, i) => ({
    id: typeof o.id === 'number' ? o.id : i + 1,
    waveform: o.waveform ?? 'saw',
    level: clamp(Number(o.level ?? 100), 0, 127),
    tuning_semitones: clamp(Number(o.tuning_semitones ?? 0), -24, 24),
    fine_cents: clamp(Number(o.fine_cents ?? 0), -50, 50),
    fm_ratio: Math.max(0, Math.min(32, Number(o.fm_ratio ?? 1))),
    fm_index: clamp(Number(o.fm_index ?? 0), 0, 127),
    ...(o.pulse_width !== undefined ? { pulse_width: clamp(Number(o.pulse_width), 0, 127) } : {}),
  }));

  const f = (p.filter as Record<string, unknown> | undefined) ?? {};
  p.filter = {
    type: f.type ?? 'LP24',
    cutoff: clamp(Number(f.cutoff ?? 80), 0, 127),
    resonance: clamp(Number(f.resonance ?? 20), 0, 127),
    env_amount: clamp(Number(f.env_amount ?? 0), -64, 63),
    keytrack: clamp(Number(f.keytrack ?? 64), 0, 127),
    drive: clamp(Number(f.drive ?? 0), 0, 127),
  };

  const e = (p.envelopes as Record<string, Record<string, unknown>> | undefined) ?? {};
  const adsr = (src: Record<string, unknown> = {}) => ({
    attack: clamp(Number(src.attack ?? 0), 0, 127),
    decay: clamp(Number(src.decay ?? 64), 0, 127),
    sustain: clamp(Number(src.sustain ?? 100), 0, 127),
    release: clamp(Number(src.release ?? 32), 0, 127),
  });
  p.envelopes = { amp: adsr(e.amp), filter: adsr(e.filter) };

  const lfos = (p.lfos as Array<Record<string, unknown>> | undefined) ?? [];
  p.lfos = lfos.map((l, i) => ({
    id: typeof l.id === 'number' ? l.id : i + 1,
    waveform: l.waveform ?? 'sine',
    rate: clamp(Number(l.rate ?? 48), 0, 127),
    depth: clamp(Number(l.depth ?? 0), 0, 127),
    sync: Boolean(l.sync ?? false),
    fade_in: clamp(Number(l.fade_in ?? 0), 0, 127),
  }));

  const mods = (p.mod_matrix as Array<Record<string, unknown>> | undefined) ?? [];
  p.mod_matrix = mods.slice(0, 8).map((m) => ({
    source: m.source ?? 'lfo1',
    destination: m.destination ?? 'cutoff',
    amount: clamp(Number(m.amount ?? 0), -64, 63),
  }));

  const perf = (p.performance as Record<string, unknown> | undefined) ?? {};
  p.performance = {
    glide: clamp(Number(perf.glide ?? 0), 0, 127),
    volume: clamp(Number(perf.volume ?? 100), 0, 127),
    pan: clamp(Number(perf.pan ?? 0), -64, 63),
    voice_mode: perf.voice_mode ?? 'poly',
    unison_detune: clamp(Number(perf.unison_detune ?? 0), 0, 127),
  };

  // Drop unknown category strings so Zod's default ("Misc") kicks in cleanly.
  if (typeof p.category !== 'string') delete p.category;

  // M-knob target — F and Q are locked at the encoder. Drop unknown values
  // so Zod's default ("mod_knob") kicks in.
  if (typeof p.knob_m !== 'string') delete p.knob_m;

  // Arpeggiator: optional. If present, scrub bad values; otherwise leave it
  // out so the encoder writes nothing and the device's init defaults stay.
  if (isPlainObject(p.arpeggiator)) {
    const a = p.arpeggiator as Record<string, unknown>;
    const scrubbed: Record<string, unknown> = {};
    if (typeof a.style === 'string') scrubbed.style = a.style;
    if (typeof a.speed === 'string') scrubbed.speed = a.speed;
    if (a.gate !== undefined) scrubbed.gate = clamp(Number(a.gate), 0, 127);
    if (typeof a.latch === 'boolean') scrubbed.latch = a.latch;
    if (a.octaves !== undefined) scrubbed.octaves = clamp(Number(a.octaves), 1, 4);
    if (a.pattern_length !== undefined) scrubbed.pattern_length = clamp(Number(a.pattern_length), 1, 16);
    if (Array.isArray(a.steps)) {
      scrubbed.steps = a.steps.slice(0, 16).map((s) => (typeof s === 'string' ? s : 'auto'));
    }
    p.arpeggiator = scrubbed;
  } else if (p.arpeggiator !== undefined) {
    delete p.arpeggiator;
  }

  return p;
}

// ── Public API ───────────────────────────────────────────────────────────────

export interface ValidationResult {
  ok: boolean;
  patch: Patch;
  issues: string[];
}

/**
 * Take an unknown blob (typically from the LLM), merge it onto the default
 * patch, coerce out-of-range numbers, then run Zod for the strict pass.
 * Always returns a *valid* patch — issues describe what we had to fix.
 */
export function validatePatch(input: unknown): ValidationResult {
  const issues: string[] = [];

  const merged = deepMerge(DEFAULT_PATCH, input);
  const coerced = coerce(merged);

  const parsed = PatchSchema.safeParse(coerced);
  if (parsed.success) return { ok: true, patch: parsed.data, issues };

  for (const i of parsed.error.issues) issues.push(`${i.path.join('.')}: ${i.message}`);
  // Last-resort: return the default rather than throw — the UI will surface issues.
  return { ok: false, patch: DEFAULT_PATCH, issues };
}
