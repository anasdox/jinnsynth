// Provider-agnostic LLM interface used by the agent functions. Whatever shell
// hosts core/ — Express proxy, MCP server, CLI, tests — supplies its own
// implementation of LLMClient. This is the seam that "decorrelates the LLM
// from the tool".

export interface LLMClient {
  /** Send a system + user message pair, expect strict JSON back. */
  chatJSON(system: string, user: string): Promise<unknown>;
}

export interface OpenAIClientConfig {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  temperature?: number;
  /** Override fetch (testing). Defaults to globalThis.fetch. */
  fetchImpl?: typeof fetch;
}

/**
 * Default client for any OpenAI-compatible Chat Completions endpoint
 * (OpenAI, Azure, Together, local LM Studio, etc.). Uses standard fetch so it
 * runs in Node 18+, browsers, and edge runtimes alike.
 */
export function createOpenAIClient(config: OpenAIClientConfig): LLMClient {
  const baseUrl = config.baseUrl ?? 'https://api.openai.com/v1';
  const model = config.model ?? 'gpt-4o-mini';
  const temperature = config.temperature ?? 0.7;
  const f = config.fetchImpl ?? fetch;

  return {
    async chatJSON(system, user) {
      const res = await f(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          response_format: { type: 'json_object' },
          temperature,
        }),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`upstream ${res.status}: ${txt.slice(0, 500)}`);
      }
      const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = body.choices?.[0]?.message?.content ?? '{}';
      try {
        return JSON.parse(content);
      } catch {
        // Some providers wrap JSON in ```json fences despite response_format.
        const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/);
        if (fenced) return JSON.parse(fenced[1]);
        throw new Error('upstream returned non-JSON content');
      }
    },
  };
}
