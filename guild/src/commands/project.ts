/** `guild project check <name>` (spec 0003 story 15): the Project's ./setup and ./verify, boxed, in a throwaway clone, at zero tokens. */
import type { Command } from "../cli.ts";
import { errorMessage } from "../errors.ts";
import { checkProject } from "../project-check.ts";

const command: Command = {
  name: "project",
  usage: "project check <name>",
  summary: "Run a Project's ./setup and ./verify once, boxed, in a throwaway clone of its main (zero tokens); exit 1 when either fails",
  async run(args) {
    if (args.length !== 2 || args[0] !== "check") {
      console.error("guild project: usage: guild project check <name>");
      return 1;
    }
    try {
      const result = await checkProject(args[1]);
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
