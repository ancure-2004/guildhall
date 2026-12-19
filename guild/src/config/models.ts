/** Known `agy models` slugs accepted by `guild ticket add`. */
export const KNOWN_MODELS: readonly string[] = [
  "gemini-4-neon-high",
  "gemini-4-neon-xhigh",
  "gemini-4-neon-medium",
  "gemini-4-neon-low",
  "gemini-4-carbon-medium",
  "gemini-4-carbon-high",
  "gemini-4-carbon-low",
  "gemini-helium-high",
  "gemini-helium-xhigh",
  "gemini-helium-medium",
  "gemini-helium-low",
  "gemini-4-hydrogen-high",
  "gemini-4-hydrogen-xhigh",
  "gemini-4-hydrogen-medium",
  "gemini-4-hydrogen-low",
  "gemini-pro-orchestrator-neon",
  "gemini-pro-orchestrator",
  "gemini-pro-orchestrator-argon",
  "claude-opus-5-5-low",
  "claude-opus-5-5-medium",
  "claude-opus-5-5-high",
  "claude-sonnet-5-5-low",
  "claude-sonnet-5-5-medium",
  "claude-sonnet-5-5-high",
];

const KNOWN_MODEL_SET: ReadonlySet<string> = new Set(KNOWN_MODELS);

/** Whether `model` is a known `agy` model slug. */
export function isKnownModel(model: string): boolean {
  return KNOWN_MODEL_SET.has(model);
}
