/**
 * `guild tomorrow`: plain-text notes saved today and shown by `guild today` tomorrow.
 */
import type { Command } from "../cli.ts";
import { appendTomorrowNote, clearTomorrowNotes, readTomorrowNotes } from "../tickets/tomorrow.ts";

const USAGE = "tomorrow [<note> | --clear]";

function tomorrow(args: string[]): number {
  if (args.length === 0) {
    const notes = readTomorrowNotes();
    console.log(notes.length === 0 ? "No notes for tomorrow." : notes.join("\n"));
    return 0;
  }

  if (args.length === 1 && args[0] === "--clear") {
    clearTomorrowNotes();
    console.log("Cleared tomorrow's notes.");
    return 0;
  }

  if (args.some((a) => a.startsWith("-"))) {
    console.error(`guild tomorrow: usage: guild ${USAGE}`);
    return 1;
  }

  const text = args.join(" ").trim();
  if (text === "") {
    console.error(`guild tomorrow: note cannot be empty\nusage: guild ${USAGE}`);
    return 1;
  }

  appendTomorrowNote(text);
  console.log(`Saved note for tomorrow: ${text}`);
  return 0;
}

const tomorrowCommand: Command = {
  name: "tomorrow",
  usage: USAGE,
  summary: "Save, show, or clear plain-text notes for tomorrow",
  run: tomorrow,
};

export default tomorrowCommand;
