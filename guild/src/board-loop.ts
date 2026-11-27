/** `guild board`'s redraw loop: hide the cursor, draw a frame every few seconds, and put the terminal back however the board ends. */
const HIDE_CURSOR = "\x1b[?1049h\x1b[?25l";
const SHOW_CURSOR = "\x1b[?25h\x1b[?1049l";

/** Cursor to the top left, each line cleared to its end, and everything below the frame cleared. */
const redraw = (frame: string[]): string => "\x1b[H" + frame.map((l) => `${l}\x1b[K`).join("\n") + "\n\x1b[J";

/**
 * Draw `frame()` now and every `everyMs` until SIGINT, SIGTERM or SIGHUP, or until stdout is closed (EPIPE); resolves 0.
 * The terminal is put back once, on whichever of those comes first or when the process exits. A new draw never starts while
 * the last one is still being written.
 */
export function redrawUntilStopped(frame: () => string[], everyMs: number, screen: boolean): Promise<number> {
  return new Promise((done) => {
    let restored = false;
    let writing = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      if (screen) {
        try {
          process.stdout.write(SHOW_CURSOR);
        } catch {
          return;
        }
      }
    };
    const stop = () => {
      clearInterval(timer);
      restore();
      done(0);
    };
    const draw = () => {
      if (writing || restored) return;
      writing = true;
      try {
        process.stdout.write(screen ? redraw(frame()) : frame().join("\n") + "\n\n", () => (writing = false));
      } catch (err) {
        writing = false;
        process.stderr.write(`guild board: ${err instanceof Error ? err.message : String(err)}\n`);
      }
    };
    process.stdout.on("error", stop);
    process.on("exit", restore);
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, stop);
    if (screen) process.stdout.write(HIDE_CURSOR);
    const timer = setInterval(draw, everyMs);
    draw();
  });
}
