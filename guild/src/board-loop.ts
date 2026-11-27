/** `guild board`'s redraw loop: hide the cursor, draw a frame every few seconds, and put the terminal back on Ctrl-C or SIGTERM. */
const HIDE_CURSOR = "\x1b[?1049h\x1b[?25l";
const SHOW_CURSOR = "\x1b[?25h\x1b[?1049l";
/** Cursor to the top left, each line cleared to its end, and everything below the frame cleared. */
const REDRAW = (frame: string[]) => "\x1b[H" + frame.map((l) => `${l}\x1b[K`).join("\n") + "\n\x1b[J";

/** Draw `frame()` now and every `everyMs` until a stop signal; resolves 0 once the terminal is restored. */
export function redrawUntilStopped(frame: () => string[], everyMs: number, screen: boolean): Promise<number> {
  return new Promise((done) => {
    const draw = () => {
      try {
        process.stdout.write(screen ? REDRAW(frame()) : frame().join("\n") + "\n\n");
      } catch (err) {
        process.stderr.write(`guild board: ${err instanceof Error ? err.message : String(err)}\n`);
      }
    };
    if (screen) process.stdout.write(HIDE_CURSOR);
    draw();
    const timer = setInterval(draw, everyMs);
    const stop = () => {
      clearInterval(timer);
      if (screen) process.stdout.write(SHOW_CURSOR);
      done(0);
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}
