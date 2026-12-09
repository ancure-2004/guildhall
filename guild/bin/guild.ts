#!/usr/bin/env node
if (Number(process.versions.node.split(".")[0]) < 22) {
  console.error("guild requires Node.js >= 22");
  process.exit(1);
}
const { main } = await import("../src/cli.ts");

process.exitCode = await main(process.argv.slice(2));
