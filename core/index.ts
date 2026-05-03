// Public surface of core/ — anything outside (Svelte UI, Express proxy,
// future MCP server) should import from here, not from sub-paths, so we can
// reorganise internals freely.

export * from './schema/patch';
export * from './schema/validator';

export * from './generator/types';
export * from './generator/prompts';
export * from './generator/llm';
export * from './generator/agent';

export * from './midi/program';
export * from './midi/identity';

export * from './presets/randomize';
