/** `guild project check <name>` and `guild project installs <name>` (spec 0003 story 15, IB.2). */
import type { Command } from "../cli.ts";
import { errorMessage } from "../errors.ts";
import { projectInstalls } from "../installs.ts";
import { checkProject } from "../project-check.ts";

const command: Command = {
  name: "project",
  usage: "project check <name> | project installs <name>",
  summary: "Run a Project's ./setup and ./verify, or inspect its shared install hash and build state",
  async run(args) {
    if (args.length !== 2 || (args[0] !== "check" && args[0] !== "installs")) {
      console.error("guild project: usage: guild project check <name> | guild project installs <name>");
      return 1;
    }
    const [subcommand, name] = args;
    if (subcommand === "installs") {
      try {
        const result = projectInstalls(name);
        if ("refused" in result) {
          console.error(`guild project installs: ${result.refused.split("\n")[0]}`);
          return 1;
        }
        console.log(result.line);
        return 0;
      } catch (err) {
        console.error(`guild project installs: ${errorMessage(err).split("\n")[0]}`);
        return 1;
      }
    }
    try {
      const result = await checkProject(name);
      if ("refused" in result) {
        console.error(`guild project check: ${result.refused.split("\n")[0]}`);
        return 1;
      }
      console.log(result.lines.join("\n"));
      return result.passed ? 0 : 1;
    } catch (err) {
      console.error(`guild project check: ${errorMessage(err).split("\n")[0]}`);
      return 1;
    }
  },
};

export default command;
