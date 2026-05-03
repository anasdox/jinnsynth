// Shape returned by /api/explain — kept loose-ish: the LLM may add fields, and
// the UI just renders whatever it finds.

export interface Explanation {
  summary: string;
  sound_design: string[];
  music_theory: string[];
  parameter_reasoning: Record<string, string>;
  listening_tips: string[];
}

export const EMPTY_EXPLANATION: Explanation = {
  summary: '',
  sound_design: [],
  music_theory: [],
  parameter_reasoning: {},
  listening_tips: [],
};
