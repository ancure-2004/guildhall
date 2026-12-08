/** `guild board`'s redraw loop: hide the cursor, draw a frame every few seconds, handle keys/resize, and restore the terminal on exit. */
const HIDE_CURSOR = "\x1b[?1049h\x1b[?25l";
const SHOW_CURSOR = "\x1b[?25h\x1b[?1049l";

/** Cursor to the top left, each line cleared to its end, and everything below the frame cleared. */
const redraw = (frame: string[]): string => "\x1b[H" + frame.map((l) => `${l}\x1b[K`).join("\n") + "\n\x1b[J";

/**
 * Draw `frame()` now and every `everyMs` until `q`, Ctrl-C, SIGINT, SIGTERM, SIGHUP, or closed stdout (EPIPE); resolves 0.
 * Restores raw mode, cursor, and alt-screen once on whichever comes first or on process exit.
 */
export function redrawUntilStopped(
  frame: (advance?: boolean) => string[],
  everyMs: number,
  screen: boolean,
  onMove?: (delta: number) => void,
): Promise<number> {
  return new Promise((done) => {
    let restored = false;
    let writing = false;
    const ttyIn = process.stdin.isTTY === true;
    const restore = () => {
      if (restored) return;
      restored = true;
      if (ttyIn) {
        try {
          process.stdin.setRawMode(false);
          process.stdin.pause();
        } catch {
          return;
        }
      }
      if (screen) {
        try {
          process.stdout.write(SHOW_CURSOR);
        } catch {
          return;
        }
      }
    };
    const draw = (advance = true) => {
      if (writing || restored) return;
      writing = true;
      try {
        const lines = frame(advance);
        process.stdout.write(screen ? redraw(lines) : lines.join("\n") + "\n\n", () => (writing = false));
      } catch (err) {
        writing = false;
        process.stderr.write(`guild board: ${err instanceof Error ? err.message : String(err)}\n`);
      }
    };
    const onResize = () => draw(false);
    const onData = (buf: Buffer) => {
      const key = buf.toString("utf8");
      if (key === "q" || key === "\x03") return stop();
      if (!onMove) return;
      if (key === "\x1b[A" || key === "k") {
        onMove(-2);
        draw(false);
      } else if (key === "\x1b[B" || key === "j") {
        onMove(2);
        draw(false);
      } else if (key === "\x1b[D" || key === "h") {
        onMove(-1);
        draw(false);
      } else if (key === "\x1b[C" || key === "l") {
        onMove(1);
        draw(false);
      }
    };
    const stop = () => {
      clearInterval(timer);
      process.stdout.off("resize", onResize);
      if (ttyIn) process.stdin.off("data", onData);
      restore();
      done(0);
    };
    process.stdout.on("error", stop);
    process.stdout.on("resize", onResize);
    process.on("exit", restore);
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, stop);
    if (ttyIn) {
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.on("data", onData);
    }
    if (screen) process.stdout.write(HIDE_CURSOR);
    const timer = setInterval(() => draw(true), everyMs);
    draw(true);
  });
}
