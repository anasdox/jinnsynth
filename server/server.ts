import express from 'express';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createOpenAIClient,
  generatePatch,
  explainPatch,
  refinePatch,
  type Patch,
} from '../core/index.js';

// Tiny .env loader — avoids pulling in dotenv as a dep just for two keys.
function loadEnv() {
  const file = resolve(process.cwd(), '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const [, k, v] = m;
    if (!process.env[k]) process.env[k] = v.replace(/^['"]|['"]$/g, '');
  }
}
loadEnv();

const PORT = Number(process.env.PORT ?? 3001);
const apiKey = process.env.OPENAI_API_KEY ?? '';
const baseUrl = process.env.OPENAI_BASE_URL;
const model = process.env.OPENAI_MODEL;

if (!apiKey) {
  console.warn('[jinnsynth] OPENAI_API_KEY not set — /api/* will fail until you add one.');
}

// Single LLM client for the whole process. The agent functions below take it
// as a parameter, so swapping providers is one line.
const llm = createOpenAIClient({ apiKey, baseUrl, model });

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true, model: model ?? 'gpt-4o-mini' }));

app.post('/api/generate', async (req, res) => {
  const prompt = String(req.body?.prompt ?? '').slice(0, 2000);
  if (!prompt) return res.status(400).json({ error: 'prompt required' });
  try {
    const { patch, issues } = await generatePatch(llm, prompt);
    res.json({ patch, issues });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/explain', async (req, res) => {
  const patch = req.body?.patch as Patch | undefined;
  const originalPrompt = String(req.body?.originalPrompt ?? '').slice(0, 2000);
  if (!patch) return res.status(400).json({ error: 'patch required' });
  try {
    const explanation = await explainPatch(llm, patch, originalPrompt);
    res.json({ explanation });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/refine', async (req, res) => {
  const previousPatch = req.body?.previousPatch as Patch | undefined;
  const instruction = String(req.body?.instruction ?? '').slice(0, 2000);
  if (!previousPatch || !instruction) {
    return res.status(400).json({ error: 'previousPatch and instruction required' });
  }
  try {
    const result = await refinePatch(llm, previousPatch, instruction);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.listen(PORT, () => {
  console.log(`[jinnsynth] proxy listening on http://localhost:${PORT} (model: ${model ?? 'gpt-4o-mini'})`);
});
