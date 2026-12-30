import { runSync } from "../runner/steps.ts";

/** Built-in fallback `agy models` slugs accepted by `guild ticket add` when `agy models` is unavailable or unparseable. */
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
const MODEL_SLUG_RE = /^[a-z0-9][a-z0-9._-]*$/;
const MODEL_CACHE_TTL_MS = 5 * 60_000;

let cachedModels: { slugs: ReadonlySet<string>; expiresAt: number } | undefined;

/** Parse tab-separated `<slug>\t<Display Name>` lines from `agy models` output. */
export function parseModelSlugs(output: string): string[] {
  const slugs: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    const tab = line.indexOf("\t");
    if (tab === -1) continue;
    const slug = line.slice(0, tab).trim();
    const displayName = line.slice(tab + 1).trim();
    if (!MODEL_SLUG_RE.test(slug) || displayName.length === 0) continue;
    slugs.push(slug);
  }
  return slugs;
}

/** Load known `agy` model slugs from `agy models` with an in-memory TTL cache, falling back to `KNOWN_MODELS`. */
export function loadKnownModels(): ReadonlySet<string> {
  const now = Date.now();
  if (cachedModels !== undefined && now < cachedModels.expiresAt) {
    return cachedModels.slugs;
  }
  const result = runSync("agy", ["models"], { encoding: "utf8", timeout: 5_000 });
  const parsed = result.error || result.status !== 0 || !result.stdout ? [] : parseModelSlugs(result.stdout);
  const slugs: ReadonlySet<string> = parsed.length > 0 ? new Set(parsed) : KNOWN_MODEL_SET;
  cachedModels = { slugs, expiresAt: now + MODEL_CACHE_TTL_MS };
  return slugs;
}

/** Clear the in-memory model slug cache. */
export function clearModelCache(): void {
  cachedModels = undefined;
}

/** Whether `model` is a known `agy` model slug, checking built-in `KNOWN_MODELS` before spawning `agy models`. */
export function isKnownModel(model: string): boolean {
  return KNOWN_MODEL_SET.has(model) || loadKnownModels().has(model);
}
