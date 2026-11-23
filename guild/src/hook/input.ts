// The one place that knows the harness's hook payload shape (agy today).
// Source: agy built-in agy-customizations skill, docs/hooks.md. Payload is
// camelCase JSON; PreToolUse/PostToolUse carry `toolCall: {id, name, args}`.
// agy sends no Role, so the Role comes from GUILD_ROLE, set when the Worker
// is launched (`GUILD_ROLE=builder agy --agent builder`).

export type ToolCall = { id?: string; name: string; args: Record<string, unknown> };

/** A harness-neutral view of one hook call. */
export type HookInput = {
  /** agy's reported working folder; recorded only, never trusted as the Project (ticket 12). */
  cwd: string;
  /** From GUILD_ROLE; undefined when unset or empty. */
  role: string | undefined;
  /** From GUILD_PROJECT_DIR: the Worker's folder, the Project root for every Rail and the Gate. */
  projectDir: string | undefined;
  conversationId?: string;
  /** Present for PreToolUse and PostToolUse. */
  toolCall?: ToolCall;
  /** The raw payload, for fields a handler needs that aren't mapped yet. */
  raw: Record<string, unknown>;
};

export function readHookInput(stdin: string): HookInput {
  const raw: unknown = JSON.parse(stdin);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("hook input is not a JSON object");
  }
  const p = raw as Record<string, unknown>;
  const cwd = typeof p.cwd === "string" && p.cwd ? p.cwd : process.cwd();
  let toolCall: ToolCall | undefined;
  const tc = p.toolCall as Record<string, unknown> | undefined;
  if (tc && typeof tc === "object" && typeof tc.name === "string") {
    const args = tc.args && typeof tc.args === "object" ? (tc.args as Record<string, unknown>) : {};
    toolCall = { id: typeof tc.id === "string" ? tc.id : undefined, name: tc.name, args };
  }
  return {
    cwd,
    role: process.env.GUILD_ROLE || undefined,
    projectDir: process.env.GUILD_PROJECT_DIR || undefined,
    conversationId: typeof p.conversationId === "string" ? p.conversationId : undefined,
    toolCall,
    raw: p,
  };
}

/**
 * The output that hands `text` to the Worker's model as context: one agy
 * system message (its `systemMessage` step needs a nested object). agy honours
 * `injectSteps` only from SessionStart, PreInvocation and PostInvocation, not
 * from PostToolUse (ticket 12 run 2), so lint findings are saved by PostToolUse
 * and sent from `post-invocation` (ticket 15). The one place that knows this shape.
 */
export function messageToWorker(text: string): Record<string, unknown> {
  return { injectSteps: [{ systemMessage: { systemMessage: text } }] };
}
