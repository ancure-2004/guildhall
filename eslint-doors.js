/**
 * The safe-door rules (ADR 0009 "Next", examples: checks/door-rules.test.ts): the cheap path to the safe door, not the
 * security boundary, which is the Box. A door is the one module that may do a dangerous thing; a file on `allowed`
 * breaks its rule today and sits on a list that may only shrink (the test runs the real rule on each listed file and
 * demands `cap` equal the list length). Known limits, each a miss the Box still covers:
 * - a program name held in a variable or built at runtime;
 * - a program run through `sh -c`, `env` or another wrapper, or through a package other than child_process;
 * - an alias made after its first use, or by destructuring (`const { spawn } = cp`).
 * DOORS: one record per rule, read by eslint.config.js and the test.
 */
export const DOORS = {
  "git-door": {
    id: "guild/git-door",
    program: "git",
    doors: ["guild/src/git-safe.ts"],
    allowed: ["guild/src/delivery/git.ts", "guild/src/commands/privacy-check.ts"],
    cap: 2,
    message: (r) => `Git runs only through ${r.doors.join(", ")} (ADR 0009): its commands switch off config that runs commands and check the checkout. Call safeGitCommand or gitSync.`,
  },
  "gh-door": {
    id: "guild/gh-door",
    program: "gh",
    doors: ["guild/src/delivery/*.ts"],
    allowed: ["guild/src/landed.ts", "guild/src/landed-evidence.ts"],
    cap: 2,
    message: (r) => `gh is called only from the delivery modules, ${r.doors.join(", ")} (ADR 0009). Call the delivery module that owns the step.`,
  },
  "process-door": {
    id: "guild/process-door",
    doors: ["guild/src/runner/steps*.ts", "guild/src/git-safe.ts"],
    allowed: [
      "guild/src/backlog.ts",
      "guild/src/copies.ts",
      "guild/src/copy-changes.ts",
      "guild/src/delivery/git.ts",
      "guild/src/landed-evidence.ts",
      "guild/src/landed.ts",
      "guild/src/notify.ts",
      "guild/src/neutral-repo.ts",
      "guild/src/commands/privacy-check.ts",
      "guild/src/hook/lint.ts",
      "adapters/agy/worker.ts",
    ],
    cap: 11,
    message: (r) => `Child processes start only through the exec and Box modules (ADR 0009): ${r.doors.join(", ")}. Call exec or boxedCommand instead of importing node:child_process.`,
  },
};

/** Calls that start a program: the first argument, or the first item of an argv array, names it. */
const STARTERS = new Set(["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork", "boxedCommand", "startProcess", "runSync"]);

/** Whether `value` names the child_process module. */
function isChild(value) {
  return value === "child_process" || value === "node:child_process";
}

/** The string a node holds if it is a plain string or a template with no holes, else undefined. */
function textOf(node) {
  if (!node) return undefined;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0].value.cooked ?? undefined;
  return undefined;
}

/** Whether `node` reaches child_process by require, createRequire(...)(...) or process.getBuiltinModule(...). */
function loadsChild(node) {
  if (!isChild(textOf(node.arguments[0]))) return false;
  const callee = node.callee;
  if (callee.type === "Identifier") return callee.name === "require";
  if (callee.type === "MemberExpression") return callee.property.name === "getBuiltinModule";
  return callee.type === "CallExpression" && (callee.callee.name === "createRequire" || callee.callee.property?.name === "createRequire");
}

/** A rule that reports a program start naming the record's program: a starter call (direct, aliased or on a child_process object) or a `file:` property. */
function programRule(record) {
  const named = new RegExp(`^(.*/)?${record.program}(\\s|$)`);
  const message = record.message(record);
  return {
    meta: { type: "problem", schema: [], messages: { door: message } },
    create(context) {
      const aliases = new Set();
      const objects = new Set();
      return {
        ImportDeclaration(node) {
          if (!isChild(node.source.value)) return;
          for (const s of node.specifiers) (s.type === "ImportSpecifier" ? aliases : objects).add(s.local.name);
        },
        VariableDeclarator(node) {
          if (node.id.type !== "Identifier") return;
          const init = node.init;
          if (init?.type === "Identifier" && (STARTERS.has(init.name) || aliases.has(init.name))) aliases.add(node.id.name);
          if (init?.type === "CallExpression" && loadsChild(init)) objects.add(node.id.name);
        },
        Property(node) {
          const key = node.key.type === "Identifier" ? node.key.name : textOf(node.key);
          if (key === "file" && textOf(node.value) === record.program) context.report({ node, messageId: "door" });
        },
        CallExpression(node) {
          const callee = node.callee;
          const starts =
            callee.type === "Identifier"
              ? STARTERS.has(callee.name) || aliases.has(callee.name)
              : callee.type === "MemberExpression" && callee.object.type === "Identifier" && objects.has(callee.object.name) && STARTERS.has(callee.property.name);
          if (!starts) return;
          const first = node.arguments[0];
          const asked = first?.type === "ArrayExpression" ? textOf(first.elements[0] ?? undefined) : textOf(first);
          if (asked !== undefined && named.test(asked)) context.report({ node, messageId: "door" });
        },
      };
    },
  };
}

/** A rule that reports any value import, re-export or load of node:child_process. Type-only imports are fine. */
function processRule(record) {
  const typeOnly = (node) => node.importKind === "type" || (node.specifiers.length > 0 && node.specifiers.every((s) => s.type === "ImportSpecifier" && s.importKind === "type"));
  return {
    meta: { type: "problem", schema: [], messages: { door: record.message(record) } },
    create(context) {
      const report = (node) => context.report({ node, messageId: "door" });
      return {
        ImportDeclaration(node) {
          if (isChild(node.source.value) && !typeOnly(node)) report(node);
        },
        ExportNamedDeclaration(node) {
          if (node.source && isChild(node.source.value) && node.exportKind !== "type") report(node);
        },
        ExportAllDeclaration(node) {
          if (isChild(node.source.value) && node.exportKind !== "type") report(node);
        },
        ImportExpression(node) {
          if (isChild(textOf(node.source))) report(node);
        },
        CallExpression(node) {
          if (loadsChild(node)) report(node);
        },
      };
    },
  };
}

/** The three rules, by name, for the plugin in eslint.config.js. */
export const doorRules = {
  "git-door": programRule(DOORS["git-door"]),
  "gh-door": programRule(DOORS["gh-door"]),
  "process-door": processRule(DOORS["process-door"]),
};
