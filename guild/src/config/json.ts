/** The one JSON file reader. Returns `unknown`: callers check the shape they need. */
import { readFileSync } from "node:fs";

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** `value` as a plain JSON object, or undefined when it is not one. */
export function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}
