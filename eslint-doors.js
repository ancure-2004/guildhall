/**
 * The safe-door rules (ADR 0009 "Next", examples: checks/door-rules.test.ts), kept apart from eslint.config.js so
 * the examples can read the allowed lists. A door is the one module that may do a dangerous thing; an allowed file
 * breaks its rule today and sits on a list that may only shrink (the test holds a cap).
 * GIT_DOORS: the only module that runs git; every other git call goes through it.
 */
export const GIT_DOORS = ["guild/src/git-safe.ts"];
/** Existing git callers, to be moved behind git-safe.ts (shrink only). */
export const GIT_ALLOWED = ["guild/src/delivery-git.ts", "guild/src/commands/privacy-check.ts"];
/** The exec and Box modules, where child processes start (the Box module wraps what it starts in bwrap). */
export const PROCESS_DOORS = ["guild/src/runner-steps.ts", "guild/src/git-safe.ts", "guild/src/sandbox.ts", "guild/src/process-group.ts"];
/** Existing direct users of node:child_process, to be moved behind exec (shrink only). */
export const PROCESS_ALLOWED = [
  "guild/src/backlog.ts",
  "guild/src/copies.ts",
  "guild/src/copy-changes.ts",
  "guild/src/delivery-git.ts",
  "guild/src/landed-evidence.ts",
  "guild/src/landed.ts",
  "guild/src/notify.ts",
  "guild/src/neutral-repo.ts",
  "guild/src/commands/privacy-check.ts",
  "guild/src/hook/lint.ts",
  "adapters/agy/worker.ts",
];
/** The delivery modules, the only callers of gh. */
export const GH_DOORS = ["guild/src/delivery*.ts"];
/** Existing gh callers outside the delivery modules (shrink only). */
export const GH_ALLOWED = ["guild/src/landed.ts", "guild/src/landed-evidence.ts"];

/** Calls that start a program: the first argument, or the first item of an argv array, names it. */
const STARTERS = new Set(["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork", "boxedCommand", "startProcess", "runSync"]);

/** The string a node holds if it is a plain string or a template with no holes, else undefined. */
function textOf(node) {
  if (!node) return undefined;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0].value.cooked ?? undefined;
  return undefined;
}

/** A rule that reports a starter call naming `program` (git, gh), as `git`, a path ending in it, or a shell string starting with it. */
function programRule(program, message) {
  const named = new RegExp(`^(.*/)?${program}(\\s|$)`);
  return {
    meta: { type: "problem", schema: [], messages: { door: message } },
    create(context) {
      return {
        CallExpression(node) {
          const callee = node.callee;
          const name = callee.type === "Identifier" ? callee.name : callee.type === "MemberExpression" ? callee.property.name : undefined;
          if (!name || !STARTERS.has(name)) return;
          const first = node.arguments[0];
          const asked = first?.type === "ArrayExpression" ? textOf(first.elements[0] ?? undefined) : textOf(first);
          if (asked !== undefined && named.test(asked)) context.report({ node, messageId: "door" });
        },
      };
    },
  };
}

/** A rule that reports any value import of node:child_process: static, dynamic or require. Type-only imports are fine. */
const processDoor = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      door:
        "Child processes start only through the exec and Box modules (ADR 0009): guild/src/runner-steps.ts (exec), guild/src/sandbox.ts (the Box), guild/src/git-safe.ts (git) and guild/src/process-group.ts. " +
        "Call exec or boxedCommand instead of importing node:child_process.",
    },
  },
  create(context) {
    const isChild = (value) => value === "child_process" || value === "node:child_process";
    return {
      ImportDeclaration(node) {
        if (!isChild(node.source.value) || node.importKind === "type") return;
        if (node.specifiers.length > 0 && node.specifiers.every((s) => s.type === "ImportSpecifier" && s.importKind === "type")) return;
        context.report({ node, messageId: "door" });
      },
      ImportExpression(node) {
        if (isChild(textOf(node.source))) context.report({ node, messageId: "door" });
      },
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "require" && isChild(textOf(node.arguments[0]))) {
          context.report({ node, messageId: "door" });
        }
      },
    };
  },
};

/** The three rules, by name, for the plugin in eslint.config.js. */
export const doorRules = {
  "git-door": programRule("git", "Git runs only through guild/src/git-safe.ts (ADR 0009): its commands switch off config that runs commands and check the checkout. Call safeGitCommand or gitSync."),
  "gh-door": programRule("gh", "gh is called only from the delivery modules, guild/src/delivery*.ts (ADR 0009). Call the delivery module that owns the step."),
  "process-door": processDoor,
};
