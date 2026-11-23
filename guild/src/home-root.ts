/** The Home repo root: the folder holding guild/, roles/, backlog/ and the rest. */
import { resolve } from "node:path";

export const HOME_ROOT = resolve(import.meta.dirname, "../..");
