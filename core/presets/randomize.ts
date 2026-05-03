import type { Patch } from '../schema/patch';
import { validatePatch } from '../schema/validator';

// Small, opinionated mutator. We don't randomise *everything* — that yields
// mush. Instead we wiggle a handful of musically interesting params and let
// the validator clamp. Amount is 0..1 (fraction of the full range).

const u7 = (n: number) => Math.max(0, Math.min(127, Math.round(n)));
const bip = (n: number) => Math.max(-64, Math.min(63, Math.round(n)));

function jitter(value: number, range: number, amount: number): number {
  const delta = (Math.random() * 2 - 1) * range * amount;
  return value + delta;
}

export function randomizePatch(patch: Patch, amount = 0.2): Patch {
  // Deep clone so callers can keep the original.
  const p: Patch = JSON.parse(JSON.stringify(patch));

  p.filter.cutoff = u7(jitter(p.filter.cutoff, 127, amount));
  p.filter.resonance = u7(jitter(p.filter.resonance, 127, amount * 0.6));
  p.filter.env_amount = bip(jitter(p.filter.env_amount, 64, amount));

  p.envelopes.amp.attack = u7(jitter(p.envelopes.amp.attack, 127, amount * 0.5));
  p.envelopes.amp.release = u7(jitter(p.envelopes.amp.release, 127, amount * 0.6));
  p.envelopes.filter.decay = u7(jitter(p.envelopes.filter.decay, 127, amount * 0.7));

  for (const o of p.oscillators) {
    o.fm_index = u7(jitter(o.fm_index, 127, amount * 0.7));
    // Tuning gets only a tiny nudge — large jumps break the tonal character.
    o.fine_cents = Math.max(-50, Math.min(50, Math.round(jitter(o.fine_cents, 50, amount * 0.4))));
  }

  for (const l of p.lfos) {
    l.rate = u7(jitter(l.rate, 127, amount * 0.5));
    l.depth = u7(jitter(l.depth, 127, amount * 0.5));
  }

  // Re-validate to catch anything weird and keep the contract simple.
  return validatePatch(p).patch;
}
