/** Interactive TTY prompts for `guild project init` options not passed via CLI flags. */
import { createInterface } from "node:readline/promises";
import type { ProjectInitOptions } from "./project-init.ts";

type AskFn = (prompt: string) => Promise<string>;

async function askBool(ask: AskFn, label: string, defaultValue: boolean): Promise<boolean> {
  const hint = defaultValue ? "[Y/n]" : "[y/N]";
  const raw = (await ask(`${label} ${hint}: `)).toLowerCase();
  if (!raw) return defaultValue;
  if (raw.startsWith("y")) return true;
  if (raw.startsWith("n")) return false;
  return defaultValue;
}

async function readPipedLines(): Promise<string[]> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks).toString("utf8").split(/\r?\n/);
}

/** Prompt for missing `guild project init` options when running interactively without `--yes`. */
export async function promptProjectInit(opts: ProjectInitOptions): Promise<ProjectInitOptions> {
  const isTty = process.stdin.isTTY === true;
  const interactive = !opts.yes && (isTty || process.env.GUILD_FORCE_TTY === "1");
  if (!interactive) return opts;

  const next: ProjectInitOptions = { ...opts };
  let close: () => void = () => {};
  let ask: AskFn;

  if (isTty) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const it = rl[Symbol.asyncIterator]();
    close = () => rl.close();
    ask = async (prompt) => {
      process.stdout.write(prompt);
      const res = await it.next();
      return res.done ? "" : res.value.trim();
    };
  } else {
    const lines = await readPipedLines();
    let idx = 0;
    ask = (prompt) => {
      process.stdout.write(prompt);
      return Promise.resolve((lines[idx++] ?? "").trim());
    };
  }

  try {
    if (next.from === undefined) {
      const from = await ask("Repo source (--from, leave blank for new repo): ");
      if (from) next.from = from;
    }
    if (next.ci === undefined) {
      next.ci = await askBool(ask, "Include GitHub Actions CI?", true);
    }
    if (next.verify === undefined) {
      next.verify = await askBool(ask, "Include ./verify script?", true);
    }
    if (next.docs === undefined) {
      next.docs = await askBool(ask, "Include GLOSSARY.md and AGENTS.md?", true);
    }
    if (next.tickets === undefined) {
      const mode = (await ask("Ticket mode (github/local) [github]: ")).toLowerCase();
      next.tickets = mode === "local" ? "local" : "github";
    }
  } finally {
    close();
  }
  return next;
}
