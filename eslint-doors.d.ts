/** One safe-door rule: its id, the modules that may do the thing, the shrink-only allowed list and its cap. */
export type Door = { id: string; program?: string; doors: string[]; allowed: string[]; cap: number; message: (record: Door) => string };
/** The door records, by rule name. */
export const DOORS: Record<"git-door" | "gh-door" | "process-door", Door>;
/** The rules, by name, for the `guild` plugin. */
export const doorRules: Record<string, unknown>;
