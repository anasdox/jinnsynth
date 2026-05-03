import { validatePatch, type Patch } from '../../core';

// Presets live in localStorage so the MVP needs no backend persistence. Keys
// are namespaced to avoid clashing with anything else on localhost.

const KEY = 'jinnsynth.presets.v1';

export interface StoredPreset {
  name: string;
  prompt: string;
  patch: Patch;
  savedAt: string;
}

function readAll(): StoredPreset[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredPreset[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(presets: StoredPreset[]) {
  localStorage.setItem(KEY, JSON.stringify(presets));
}

export function listPresets(): StoredPreset[] {
  return readAll().sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export function savePreset(name: string, prompt: string, patch: Patch): StoredPreset {
  const all = readAll().filter((p) => p.name !== name);
  const entry: StoredPreset = { name, prompt, patch, savedAt: new Date().toISOString() };
  all.push(entry);
  writeAll(all);
  return entry;
}

export function deletePreset(name: string) {
  writeAll(readAll().filter((p) => p.name !== name));
}

export function loadPreset(name: string): StoredPreset | null {
  const found = readAll().find((p) => p.name === name);
  if (!found) return null;
  // Re-validate on load: guards against schema drift on saved presets.
  const { patch } = validatePatch(found.patch);
  return { ...found, patch };
}
