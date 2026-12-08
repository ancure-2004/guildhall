/** `guild config`: print the settings guild runs with (defaults filled in), or why the file is refused. */
import type { Command } from "../cli.ts";
import { configFile, readConfig } from "../config/config.ts";

const configCommand: Command = {
  name: "config",
  usage: "config",
  summary: "Show the settings for running Workers (guild.config.json, defaults filled in)",
  run(args) {
    if (args.length > 0) {
      console.error("guild config: usage: guild config");
      return 1;
    }
    const config = readConfig();
    if (typeof config === "string") {
      console.error(`guild config: ${config}`);
      return 1;
    }
    console.log(`${configFile()}\n${JSON.stringify(config, null, 2)}`);
    return 0;
  },
};

export default configCommand;
