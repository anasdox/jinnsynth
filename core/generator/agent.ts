// High-level operations that the rest of the world calls. They take an
// LLMClient (no provider knowledge), drive the prompts, and run the result
// through the validator so callers always get a well-formed Patch.
//
// The Express proxy, the future MCP server, and any future CLI all import
// from here — the LLM is just a parameter.

import type { Patch } from '../schema/patch';
import { validatePatch } from '../schema/validator';
import { EXPLAIN_SYSTEM, PATCH_SYSTEM, REFINE_SYSTEM } from './prompts';
import type { LLMClient } from './llm';
import { EMPTY_EXPLANATION, type Explanation } from './types';

export async function generatePatch(
  llm: LLMClient,
  prompt: string,
): Promise<{ patch: Patch; issues: string[] }> {
  const raw = await llm.chatJSON(PATCH_SYSTEM, prompt);
  return validatePatch(raw);
}

export async function explainPatch(
  llm: LLMClient,
  patch: Patch,
  originalPrompt: string,
): Promise<Explanation> {
  const user = `Original prompt: ${originalPrompt || '(none)'}\n\nPatch JSON:\n${JSON.stringify(patch)}`;
  const raw = (await llm.chatJSON(EXPLAIN_SYSTEM, user)) as Partial<Explanation>;
  return { ...EMPTY_EXPLANATION, ...(raw ?? {}) };
}

export async function refinePatch(
  llm: LLMClient,
  previousPatch: Patch,
  instruction: string,
): Promise<{ updated_patch: Patch; changes_explanation: string[]; issues: string[] }> {
  const user = `Previous patch:\n${JSON.stringify(previousPatch)}\n\nInstruction: ${instruction}`;
  const result = (await llm.chatJSON(REFINE_SYSTEM, user)) as {
    updated_patch: unknown;
    changes_explanation?: string[];
  };
  const validated = validatePatch(result.updated_patch);
  return {
    updated_patch: validated.patch,
    changes_explanation: result.changes_explanation ?? [],
    issues: validated.issues,
  };
}
