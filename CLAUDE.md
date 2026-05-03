# CLAUDE.md — jinnsynth

Project-level instructions for Claude Code. Read this first when working in this
repo. **This file is self-improving:** every time the user gives a correction
or a validated preference, append it to the *Feedback log* at the bottom, then
roll it up into the relevant section above.

## Project in one paragraph

Language-to-Synth MVP for the Audiothingies **MicroMonsta 2**. A Svelte + Vite
frontend talks to an Express proxy that holds the OpenAI key. The proxy turns
natural-language prompts into a Zod-validated patch, returns a structured
explanation (sound design + music theory + listening tips), and the frontend
sends the patch over Web MIDI. Default root note is **G**.

## Stack & toolchain (pinned)

| Concern             | Choice                                       |
| ------------------- | -------------------------------------------- |
| Frontend framework  | **Svelte 4** (not React)                     |
| Build / dev server  | Vite 5                                       |
| Backend proxy       | Express (TypeScript via `tsx`)               |
| Package manager     | **pnpm 10** (not npm/yarn)                   |
| Tool versions       | **mise** via `.mise.toml`                    |
| Task runner         | **Makefile** at repo root, calls pnpm scripts|
| Validation          | Zod                                          |
| LLM                 | OpenAI-compatible Chat Completions, JSON mode|

When changing the stack, update **all** affected files in one pass:
`package.json`, lockfile, `.mise.toml`, `Makefile`, `README.md`, configs.

## Repo layout

```
core/                    Platform-neutral package — runs in Node and browser.
  index.ts               Barrel: outside code imports from here only.
  schema/                patch.ts (Zod) + validator.ts (clamp + merge).
  generator/             prompts.ts, types.ts, llm.ts (LLMClient), agent.ts.
  midi/program.ts        176-byte MM2 SysEx encoder.
  presets/randomize.ts   Targeted mutator.
server/server.ts         Express HTTP shell — owns OPENAI_API_KEY, uses core/.
src/                     Svelte UI shell — Web MIDI, localStorage, fetch glue.
  App.svelte             Orchestrates calls.
  generator/api.ts       Fetch wrapper over /api/*.
  midi/                  webmidi.ts + micromonsta.ts (send; encoder in core/).
  presets/presets.ts     localStorage save/load.
  components/            PromptInput, PatchViewer, TheoryPanel, MidiPanel.
.mise.toml               Pinned Node 20 + pnpm 10.
Makefile                 setup / dev / build / check / clean.
```

**Import rule:** Anything in `src/` or `server/` imports from `'../core'` (the
barrel), never from `'../core/schema/patch'` etc. This lets us reorganise core
internals freely.

## Conventions

- **Defaults > errors**: the validator clamps and back-fills from
  `DEFAULT_PATCH` rather than throwing. Every code path returns a usable patch
  and surfaces issues as warnings in the UI.
- **Always pair generation with explanation**: this is a learning tool. Any
  new generation path must also produce or refresh an `Explanation`.
- **Default root note is G** unless the user explicitly asks otherwise — both
  in the schema default and in LLM prompts.
- **No secrets in the bundle**: anything touching the OpenAI key lives in
  `server/`. The frontend talks to `/api/*` only.
- **MM2 protocol — what we know**: SysEx program packet is **176 bytes**,
  header `F0 00 21 22 4D 02 03 10`, terminator `F7`, name at offset 8 (8 ASCII
  chars space-padded). Default send path is full-program SysEx dump
  (`sendPatchAsSysEx`); NRPN per-parameter is a fallback for live edits.
  Per-parameter byte offsets in `src/midi/program.ts` are hand-derived and
  should be cross-checked against the official Audiothingies MM2 MIDI
  Implementation Chart before relying on hardware behaviour.
- **No Chrome extension on top of monstaguru.com**: that editor exposes no
  integration surface (LitElement custom elements, no `window` exports, no
  postMessage), and `robots.txt` disallows `/editor`. We finish the protocol
  ourselves instead.

## How to run

```
make setup        # mise install + .env + pnpm install
make dev          # web :5173, proxy :3001
make check        # svelte-check (type pass)
```

## How this file evolves

When the user corrects an approach or confirms a non-obvious decision:

1. **Append a dated entry** to the *Feedback log* below. One line, imperative
   (`use X, not Y`) plus a short *Why*.
2. If the entry generalises, **roll it up** into the relevant section above
   (Stack, Conventions, Repo layout). Keep the log entry as the audit trail.
3. If a new entry contradicts an older one, **strike through** the old log
   entry (`~~…~~`) with a pointer to the replacement. Update the upstream
   section.
4. Keep entries terse — this file is read on every session, not skimmed.

Entries should describe *project rules*, not transient task state. Things that
belong in conversation tasks or Git history don't go here.

## Feedback log

<!-- Format: `- YYYY-MM-DD — <rule>. Why: <one-line reason>.` -->

- 2026-05-03 — Use Svelte for the frontend, not React. Why: user pivoted
  during scaffolding; keep all components as `.svelte`.
- 2026-05-03 — Use pnpm, not npm. Why: user pivoted during scaffolding;
  delete any `package-lock.json` before regenerating.
- 2026-05-03 — Pin tool versions with `mise` (Node 20, pnpm 10). Why: user
  asked for `mise` as the version manager for this project.
- 2026-05-03 — Provide a `Makefile` at repo root as the task entrypoint.
  Why: user prefers `make <target>` over remembering pnpm script names;
  Makefile should call into pnpm scripts, not duplicate logic.
- 2026-05-03 — `CLAUDE.md` self-improves: append every confirmed feedback
  here, roll it up into the sections above. Why: explicit user request.
- 2026-05-03 — Don't propose a Chrome extension on top of monstaguru.com.
  Why: bundle inspection shows zero integration surface (LitElement, no
  globals/postMessage); robots.txt disallows `/editor`. The MM2 protocol
  is finishable inside jinnsynth itself.
- 2026-05-03 — Default device send path is **SysEx program dump** (176-byte
  packet, header `F0 00 21 22 4D 02 03 10 … F7`). NRPN remains as a live-edit
  fallback. Why: the SysEx packet is atomic and the shape is known with
  confidence; NRPN per-parameter map is still unverified.
- 2026-05-03 — Pure logic lives in **`core/`** (schema, validator, prompts,
  `LLMClient`, agent, SysEx encoder, randomizer). `server/` and `src/` are
  thin shells that import from `'../core'`. Why: lets us add an MCP server
  (or CLI, or tests) on top of the same core without rewriting — the LLM is
  a parameter, not a baked-in dependency.
- 2026-05-03 — MM2 connection status: **green = output AND input both
  paired with the device by name match**. That's it. Don't gate the green
  light on a SysEx round-trip — it produces false negatives, since the MM2
  doesn't reliably reply to the Universal Identity Request even on firmware
  2.7. The Identity probe (Verify button) is informational only: when it
  succeeds, it adds a `firmware 2.7.x.y` badge; when it fails, status is
  unchanged. Activity on the input also promotes 'detected' → 'connected'
  but is no longer required.
- 2026-05-03 — **Trust MonstaGuru over micromonsta2-patch-tools** for
  protocol details. The MonstaGuru editor is a live, working integration
  visibly synchronised with hardware; Ferlay's CLI is useful but its
  parameter-offset metadata appears auto-inferred from sample patches and
  disagrees with MonstaGuru in places where MonstaGuru is demonstrably
  right (e.g., OSC1_Algo at byte 35, not 20). We use Ferlay only for
  facts that match: 176-byte length, F0/F7 framing, name field at 8..15,
  category byte map at offset 16. Header sub-command stays at 0x10
  (MonstaGuru's "edit buffer" — right semantics for live audition);
  Ferlay's 0x09 is the file-storage variant.
- 2026-05-03 — **Authoritative source for MM2 protocol is now the
  official Audiothingies MM2 Manual v2.6**
  (`/mnt/c/Users/Anas/Downloads/MicroMonsta 2 Manual EN.pdf`). The manual
  validated every MonstaGuru value-table 1:1 (filter types, mod sources/
  destinations, LFO waveforms, envelope wiring), so MonstaGuru remains the
  byte-offset source but the manual is the ground truth for *what each
  byte means*. Things the manual reveals that we still under-model:
  (a) MM2 has **3 LFOs**, schema caps at 2; (b) **10 mod-matrix slots**,
  schema caps at 8; (c) mod amount range is **-99..+99**, schema clamps
  to -64..63; (d) §7.1 publishes a full **CC chart** (CC 71=resonance,
  CC 73=ENV1 attack, CC 74=cutoff, etc.) we could use as a fallback path
  for live edits without needing the unpublished NRPN map.
- 2026-05-03 — Bug fix: `MOD_DEST_TO_BYTE['lfo1_rate']` was 0 (Off);
  correct value is 31 (manual §6.8.5 "Lfo1" speed). Same for lfo2_rate
  → 32. Affects any AI-generated patch with `mod_matrix` entries pointing
  at `lfo1_rate`/`lfo2_rate` — those modulations were silently routed to
  Off before this fix.
- 2026-05-03 — **F/Q hardware knobs are LOCKED**, M is variable.
  F → filter cutoff, Q → filter resonance, on every patch we emit, no
  exceptions. Only M is patch-specific (schema field `knob_m`, defaults
  to "mod_knob"). Why: muscle memory must work consistently — the user
  needs "F is the filter, Q is the resonance" to be true regardless of
  patch. The LLM CAN'T override F/Q (the schema doesn't expose them);
  the encoder writes KNOB_TARGET.cutoff/resonance unconditionally. The
  init template leaves all three at 0 ("system" = unmapped) which is
  why we override.
- 2026-05-03 — Prompts (`PATCH_SYSTEM`, `EXPLAIN_SYSTEM`, `REFINE_SYSTEM`)
  now embed an MM2-architecture cheatsheet derived from the manual's
  Figure 1: 3 OSCs (OSC1=Analog+FM, OSC2/3=Analog+Wavetables), OSC3 as
  the FM modulator for OSC1 and the filter, fixed roles ENV1=VCA /
  ENV2=Filter, signal flow Mixer → Filter → Drive → VCA → FX, mod-matrix
  amounts non-linear. This shapes generation choices toward what the
  device actually does.
