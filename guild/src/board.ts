/** `guild board`: a narrow side panel that redraws itself every few seconds. It only reads (no tokens, no network, nothing written). */
import type { Command } from "./cli.ts";
import { gatherBoard } from "./board-data.ts";
import { redrawUntilStopped } from "./board-loop.ts";
import { renderBoard } from "./board-render.ts";
import { BacklogError } from "./backlog.ts";

const USAGE = "board [--once] [--width <n>] [--height <n>] [--every <seconds>] [--color] [--screen]";

type Options = { once: boolean; width: number; height: number; every: number; colour: boolean; screen: boolean };

/** A whole number option, or the one-line reason it is refused. */
function number(name: string, value: string | undefined, min: number): number | string {
  const n = Number(value);
  return value !== undefined && Number.isInteger(n) && n >= min ? n : `${name} needs a whole number of at least ${min}`;
}

/** The options: the terminal's size and colour by default; --color and --screen force what a terminal would give. */
function parse(args: string[]): Options | string {
  const tty = process.stdout.isTTY === true;
  const o: Options = { once: false, width: process.stdout.columns || 50, height: process.stdout.rows || 30, every: 3, colour: false, screen: tty };
  let forceColour = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--once") o.once = true;
    else if (a === "--color") forceColour = true;
    else if (a === "--screen") o.screen = true;
    else if (a === "--width" || a === "--height" || a === "--every") {
      const min = a === "--width" ? 20 : a === "--height" ? 8 : 1;
      const n = number(a, args[++i], min);
      if (typeof n === "string") return n;
      o[a === "--width" ? "width" : a === "--height" ? "height" : "every"] = n;
    } else return `unknown option ${a}`;
  }
  o.colour = (tty || forceColour) && !process.env.NO_COLOR;
  return o;
}

/** The current time as HH:MM, local. */
function clock(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

async function board(args: string[]): Promise<number> {
  const o = parse(args);
  if (typeof o === "string") {
    console.error(`guild board: ${o}\nusage: guild ${USAGE}`);
    return 1;
  }
  const frame = () => {
    const size = o.once || !process.stdout.isTTY ? { width: o.width, height: o.height } : { width: process.stdout.columns || o.width, height: process.stdout.rows || o.height };
    return renderBoard(gatherBoard(), { ...size, colour: o.colour, clock: clock() });
  };
  if (o.once) {
    console.log(frame().join("\n"));
    return 0;
  }
  return redrawUntilStopped(frame, o.every * 1000, o.screen);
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
