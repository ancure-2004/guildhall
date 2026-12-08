/** `guild project check <name>` and `guild project installs <name> [--prune]` (spec 0003 story 15, IB.2, IB.5). */
import type { Command } from "../cli.ts";
import { errorMessage } from "../config/errors.ts";
import { projectInstalls } from "../config/installs.ts";
import { pruneProjectInstalls } from "../config/installs-prune.ts";
import { checkProject } from "../project/project-check.ts";
import { ciProject } from "../project/project-ci.ts";
import { initProject, type ProjectInitOptions } from "../project/project-init.ts";
import { promptProjectInit } from "../project/project-init-prompt.ts";

const USAGE =
  "guild project: usage: guild project check <name> | guild project installs <name> [--prune] | guild project ci <name> [--force] | guild project init <name> [--from <url-or-path>] [--ci|--no-ci] [--verify|--no-verify] [--docs|--no-docs] [--tickets github|local] [--force] [--no-check] [--yes]";

function parseInitArgs(rest: string[]): ProjectInitOptions | string {
  const opts: ProjectInitOptions = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--from") {
      const val = rest[++i];
      if (!val || val.startsWith("--")) return "missing value for --from";
      opts.from = val;
    } else if (arg === "--tickets") {
      const val = rest[++i];
      if (val !== "github" && val !== "local") return "--tickets must be github or local";
      opts.tickets = val;
    } else if (arg === "--ci") {
      opts.ci = true;
    } else if (arg === "--no-ci") {
      opts.ci = false;
    } else if (arg === "--verify") {
      opts.verify = true;
    } else if (arg === "--no-verify") {
      opts.verify = false;
    } else if (arg === "--docs") {
      opts.docs = true;
    } else if (arg === "--no-docs") {
      opts.docs = false;
    } else if (arg === "--force") {
      opts.force = true;
    } else if (arg === "--no-check") {
      opts.check = false;
    } else if (arg === "--yes" || arg === "-y") {
      opts.yes = true;
    } else {
      return `unknown flag: ${arg}`;
    }
  }
  return opts;
}

const command: Command = {
  name: "project",
  usage: "project check <name> | project installs <name> [--prune] | project ci <name> [--force] | project init <name> [options]",
  summary: "Run a Project's ./setup and ./verify, inspect/prune installs, scaffold CI, or initialize a Project",
  async run(args) {
    if (args.length < 2 || (args[0] !== "check" && args[0] !== "installs" && args[0] !== "ci" && args[0] !== "init")) {
      console.error(USAGE);
      return 1;
    }
    const [subcommand, name, ...rest] = args;
    if (subcommand === "init") {
      const parsed = parseInitArgs(rest);
      if (typeof parsed === "string") {
        console.error(`guild project init: ${parsed}`);
        return 1;
      }
      try {
        const initOpts = await promptProjectInit(parsed);
        const result = await initProject(name, initOpts);
        if ("refused" in result) {
          console.error(`guild project init: ${result.refused.split("\n")[0]}`);
          return 1;
        }
        console.log(result.lines.join("\n"));
        return result.passed ? 0 : 1;
      } catch (err) {
        console.error(`guild project init: ${errorMessage(err).split("\n")[0]}`);
        return 1;
      }
    }
    if (subcommand === "ci") {
      if (rest.length > 1 || (rest.length === 1 && rest[0] !== "--force")) {
        console.error(USAGE);
        return 1;
      }
      try {
        const result = ciProject(name, rest[0] === "--force");
        if ("refused" in result) {
          console.error(`guild project ci: ${result.refused.split("\n")[0]}`);
          return 1;
        }
        console.log(result.line);
        return 0;
      } catch (err) {
        console.error(`guild project ci: ${errorMessage(err).split("\n")[0]}`);
        return 1;
      }
    }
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
