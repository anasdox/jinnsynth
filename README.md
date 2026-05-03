# jinnsynth

Language-to-Synth MVP for the **Audiothingies MicroMonsta 2**. Describe a sound
in natural language; get a validated patch, a structured theory explanation,
and (optionally) MIDI sent straight to the device.

This is both a **creation tool** and a **learning tool** — every generation is
paired with an explanation of *why* the patch sounds the way it does.

## Architecture

```
                ┌──────────────── core/ (platform-neutral) ─────────────────┐
                │  schema (Patch/Zod) · validator · prompts · LLMClient     │
                │  agent (generatePatch / explainPatch / refinePatch)       │
                │  midi/program (SysEx encoder) · presets/randomize         │
                └────────────────────┬───────────────────┬──────────────────┘
                                     │ imports           │ imports
                          ┌──────────▼──────────┐  ┌─────▼──────────────┐
                          │ server/ (Express)   │  │ src/ (Svelte UI)   │
                          │ thin HTTP wrapper   │  │ Web MIDI · presets │
                          │ owns OPENAI_API_KEY │  │ /api/* fetch glue  │
                          └─────────────────────┘  └────────────────────┘
                                                          │ Web MIDI
                                                          ▼
                                                    MicroMonsta 2
```

The split: `core/` knows nothing about Express, fetch wrappers, the DOM, or
Web MIDI. It exposes pure functions that take an `LLMClient` as input. Both
shells (the Express proxy today, an MCP server tomorrow) become thin glue.

| Layer            | Path                  | Knows about                       |
| ---------------- | --------------------- | --------------------------------- |
| Patch shape      | `core/schema/`        | Zod, ranges, defaults             |
| LLM contract     | `core/generator/llm.ts` | `LLMClient` interface + OpenAI impl |
| Agent ops        | `core/generator/agent.ts` | `generatePatch / explainPatch / refinePatch` |
| Prompts          | `core/generator/prompts.ts` | system prompts                    |
| SysEx encoder    | `core/midi/program.ts`| 176-byte MM2 packet shape         |
| Randomiser       | `core/presets/randomize.ts` | mutator                       |
| HTTP shell       | `server/server.ts`    | Express, env, OpenAI key          |
| Browser shell    | `src/`                | Svelte, fetch, Web MIDI, localStorage |

## Run

Toolchain is pinned with **mise** (Node 20 + pnpm 10). One-shot setup:

```bash
make setup        # mise install + .env scaffold + pnpm install
$EDITOR .env      # add your OPENAI_API_KEY
make dev          # web on :5173, proxy on :3001
```

Useful targets:

| `make`        | what it does                                   |
| ------------- | ---------------------------------------------- |
| `make help`   | list targets                                   |
| `make tools`  | install pinned Node + pnpm via mise            |
| `make env`    | copy `.env.example` to `.env` (no overwrite)   |
| `make install`| `pnpm install`                                 |
| `make dev`    | run web (5173) **and** API proxy (3001)        |
| `make web`    | only the Svelte dev server                     |
| `make api`    | only the Express proxy                         |
| `make build`  | `svelte-check` + production build              |
| `make clean`  | remove `node_modules` and `dist`               |

The Svelte dev server proxies `/api/*` to the Express process automatically.
Any OpenAI-compatible endpoint works (set `OPENAI_BASE_URL` and `OPENAI_MODEL`).

## Trying it

1. Open http://localhost:5173.
2. Type a sound description, e.g. *"warm bell-like pluck in G, slightly
   metallic, breathy LFO on cutoff"*.
3. Click **Generate Patch** — you'll see:
   - the JSON patch (right-bottom),
   - the **Theory & Sound Design** panel (left-bottom) explaining each choice.
4. Refine with short instructions: *"darker, longer release"*.
5. Connect a MicroMonsta 2 over USB-MIDI, refresh outputs, hit **Send to
   MicroMonsta**.

## MIDI status

Audiothingies has not published the full MM2 NRPN/SysEx parameter map. We
expose a clean `NRPN_MAP` table in `src/midi/micromonsta.ts`; entries are
currently `null` and skipped at send time, with a structured report shown in
the UI. Fill the table (or implement SysEx) when you have a verified source.

## Patch schema (summary)

| Group         | Range / values                                                  |
| ------------- | --------------------------------------------------------------- |
| `name`        | string                                                          |
| `root_note`   | `C..B` — defaults to `G`                                        |
| `oscillators` | up to 3, each: waveform, level (0..127), tuning, FM ratio/index |
| `filter`      | LP24/LP12/HP/BP/NOTCH, cutoff, resonance, env amount, drive     |
| `envelopes`   | `amp` and `filter` ADSR (each 0..127)                           |
| `lfos`        | up to 2, each with rate/depth/sync                              |
| `mod_matrix`  | up to 8 source→dest slots, amount in -64..63                    |
| `performance` | glide, volume, pan, voice mode, unison detune                   |

The validator is forgiving: out-of-range numbers are clamped, missing fields
are filled from `DEFAULT_PATCH`, and the UI surfaces the list of fixes as a
warning tag — you always get a usable patch.

## Bonus

- **Presets** — saved to `localStorage`, listed in the MIDI panel.
- **Random variation** — small mutator that nudges filter, envelopes, FM
  index and LFOs without scrambling the tonal centre.
- **Default root G** — every generation locks to G unless the prompt says
  otherwise.

## File map

```
.
├── core/                       # platform-neutral package — runs in Node + browser
│   ├── index.ts                #   barrel: import from here only
│   ├── schema/
│   │   ├── patch.ts            #   Zod schema, defaults, vocabularies
│   │   └── validator.ts        #   forgiving validate (clamp + merge)
│   ├── generator/
│   │   ├── prompts.ts          #   PATCH_SYSTEM / EXPLAIN_SYSTEM / REFINE_SYSTEM
│   │   ├── types.ts            #   Explanation type
│   │   ├── llm.ts              #   LLMClient interface + createOpenAIClient
│   │   └── agent.ts            #   generatePatch / explainPatch / refinePatch
│   ├── midi/
│   │   └── program.ts          #   176-byte MM2 SysEx encoder
│   └── presets/
│       └── randomize.ts        #   targeted mutator
├── server/
│   └── server.ts               # Express HTTP shell (uses core/)
├── src/
│   ├── App.svelte
│   ├── main.ts
│   ├── styles.css
│   ├── components/             # PromptInput, PatchViewer, TheoryPanel, MidiPanel
│   ├── generator/api.ts        # fetch wrapper over /api/*
│   ├── midi/                   # webmidi.ts + micromonsta.ts (sender; encoder lives in core/)
│   └── presets/presets.ts      # localStorage save/load
├── index.html
├── package.json
├── svelte.config.js
├── tsconfig.json
└── vite.config.ts
```
