/** `guild board`: a side panel or full-screen TUI that redraws itself every few seconds. It only reads (no tokens, no network, nothing written). */
import type { Command } from "./cli.ts";
import { BacklogError } from "./backlog.ts";
import { gatherBoard, loadInspector } from "./board-data.ts";
import { redrawUntilStopped } from "./board-loop.ts";
import { renderBoard } from "./board-render.ts";
import { clock } from "./runner/status.ts";

const USAGE = "board [--once] [--width <n>] [--height <n>] [--every <seconds>]";

/** The options, with the least each number may be (`screen` is test-only: it draws with the screen codes without a terminal). */
const NUMBERS = { "--width": { key: "width", min: 20 }, "--height": { key: "height", min: 8 }, "--every": { key: "every", min: 1 } } as const;

type Options = { once: boolean; width: number; height: number; every: number; screen: boolean };

/** A whole number option, or the one-line reason it is refused. */
function wholeNumber(name: string, value: string | undefined, min: number): number | string {
  const n = Number(value);
  return value !== undefined && Number.isInteger(n) && n >= min ? n : `${name} needs a whole number of at least ${min}`;
}

/** The options: the terminal's size by default (50 by 30 without one); colour and the screen codes follow the terminal. */
function parse(args: string[]): Options | string {
  const o: Options = { once: false, width: process.stdout.columns || 50, height: process.stdout.rows || 30, every: 10, screen: process.stdout.isTTY === true };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--once") o.once = true;
    else if (a === "--screen") o.screen = true;
    else if (a in NUMBERS) {
      const { key, min } = NUMBERS[a as keyof typeof NUMBERS];
      const n = wholeNumber(a, args[++i], min);
      if (typeof n === "string") return n;
      o[key] = n;
    } else return `unknown option ${a}`;
  }
  return o;
}

async function board(args: string[]): Promise<number> {
  const o = parse(args);
  if (typeof o === "string") {
    console.error(`guild board: ${o}\nusage: guild ${USAGE}`);
    return 1;
  }
  const tty = process.stdout.isTTY === true;
  const colour = tty && !process.env.NO_COLOR;
  let tick = 0;
  let selectedIndex = 0;
  const frame = (advance = true) => {
    const size = o.once || !tty ? o : { width: process.stdout.columns || o.width, height: process.stdout.rows || o.height };
    const data = gatherBoard();
    if (data.tickets.length > 0) selectedIndex = Math.min(Math.max(0, selectedIndex), data.tickets.length - 1);
    else selectedIndex = 0;
    const inspector = size.width >= 95 && data.tickets[selectedIndex] ? loadInspector(data.tickets[selectedIndex]) : undefined;
    const currentTick = advance ? tick++ : tick;
    return renderBoard(data, { width: size.width, height: size.height, colour, clock: clock(new Date().toISOString()), tick: currentTick, selectedIndex, inspector });
  };
  if (o.once) {
    console.log(frame(false).join("\n"));
    return 0;
  }
  return redrawUntilStopped(frame, o.every * 1000, o.screen, (delta) => {
    selectedIndex = Math.max(0, selectedIndex + delta);
  });
}

export const boardCommand: Command = {
  name: "board",
  usage: USAGE,
  summary: "A side panel of the Runner, Verifier queue, Ready, Blocked and Requests, redrawn every few seconds",
  async run(args) {
    try {
      return await board(args);
    } catch (e) {
      if (!(e instanceof BacklogError)) throw e;
      console.error(`guild: ${e.message}`);
      return 1;
    }
  },
};
