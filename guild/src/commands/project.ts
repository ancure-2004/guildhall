/** `guild project check <name>` and `guild project installs <name> [--prune]` (spec 0003 story 15, IB.2, IB.5). */
import type { Command } from "../cli.ts";
import { errorMessage } from "../errors.ts";
import { projectInstalls } from "../installs.ts";
import { pruneProjectInstalls } from "../installs-prune.ts";
import { checkProject } from "../project-check.ts";

const command: Command = {
  name: "project",
  usage: "project check <name> | project installs <name> [--prune]",
  summary: "Run a Project's ./setup and ./verify, inspect its install hash, or prune old install stores",
  async run(args) {
    if (args.length < 2 || (args[0] !== "check" && args[0] !== "installs")) {
      console.error("guild project: usage: guild project check <name> | guild project installs <name> [--prune]");
      return 1;
    }
    const [subcommand, name, ...rest] = args;
    if (subcommand === "installs") {
      if (rest.length > 1 || (rest.length === 1 && rest[0] !== "--prune")) {
        console.error("guild project: usage: guild project check <name> | guild project installs <name> [--prune]");
        return 1;
      }
      if (rest[0] === "--prune") {
        try {
          const result = pruneProjectInstalls(name);
          if ("refused" in result) {
            console.error(`guild project installs: ${result.refused.split("\n")[0]}`);
            return 1;
          }
          console.log(result.lines.join("\n"));
          return 0;
        } catch (err) {
          console.error(`guild project installs: ${errorMessage(err).split("\n")[0]}`);
          return 1;
        }
      }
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
    if (rest.length > 0) {
      console.error("guild project: usage: guild project check <name> | guild project installs <name> [--prune]");
      return 1;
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
