import {
  validatePatch,
  EMPTY_EXPLANATION,
  type Patch,
  type Explanation,
} from '../../core';

// Browser-side fetch glue. The Express proxy now does its own validation via
// core/, but we re-validate here too — defence in depth, and lets us surface
// issues even if a future callsite hits the proxy directly.

async function postJSON<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`${path} ${res.status}: ${text || res.statusText}`);
  }
  return (await res.json()) as T;
}

export async function generatePatchFromText(prompt: string): Promise<{
  patch: Patch;
  issues: string[];
}> {
  const { patch: raw } = await postJSON<{ patch: unknown }>('/api/generate', { prompt });
  return validatePatch(raw);
}

export async function explainPatch(patch: Patch, originalPrompt: string): Promise<Explanation> {
  const { explanation } = await postJSON<{ explanation: Partial<Explanation> }>('/api/explain', {
    patch,
    originalPrompt,
  });
  return { ...EMPTY_EXPLANATION, ...(explanation ?? {}) };
}

export async function refinePatch(
  previousPatch: Patch,
  instruction: string,
): Promise<{ updated_patch: Patch; changes_explanation: string[]; issues: string[] }> {
  const result = await postJSON<{ updated_patch: unknown; changes_explanation?: string[] }>(
    '/api/refine',
    { previousPatch, instruction },
  );
  const { patch, issues } = validatePatch(result.updated_patch);
  return {
    updated_patch: patch,
    changes_explanation: result.changes_explanation ?? [],
    issues,
  };
}
