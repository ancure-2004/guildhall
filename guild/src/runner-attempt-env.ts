/**
 * The environment one Attempt's Worker runs with (split out of runner-ticket.ts, Day 6 ticket C4.2): the Runner's environment minus
 * GUILD_* and VERIFY_* (inheritedEnv), plus the Ticket's badges, its turn stop, the Guild login, and from Attempt 2 the Gate report
 * or the Reviewer's must-fix list.
 */
import { join } from "node:path";
import { configFile } from "./config.ts";
import { installStoreBinds } from "./installs.ts";
import { gateReport, type Failure } from "./runner-gate.ts";
import { turnEnv, type StopPlan } from "./runner-hard-stop.ts";
import { loginDir } from "./runner-login.ts";
import { writeMustFix } from "./runner-review.ts";
import { writeGateReport } from "./runner-state.ts";
import { inheritedEnv } from "./runner-steps.ts";
import type { TicketHeader } from "./ticket.ts";

/** What an Attempt's environment is made from: the Ticket, its copy and base, the Attempt's folder and number, the stop plan, the base's servers and lint, and what the last Attempt left (must-fix list or Gate failure). */
export type AttemptInputs = { header: TicketHeader; id: string; base: string; copy: string; ticketFile: string; dir: string; attempt: number; plan: StopPlan; servers?: string; lint?: string; mustFix?: string[]; failure?: Failure };

/** The Worker's environment for one Attempt; writes the must-fix list and Gate report it points at. */
export function attemptEnv(a: AttemptInputs): NodeJS.ProcessEnv {
  const store = installStoreBinds(a.header.project, a.copy);
  const env: NodeJS.ProcessEnv = {
    ...inheritedEnv(),
    ...(store?.env ?? {}),
    GUILD_ROLE: a.header.role,
    GUILD_PROJECT: a.header.project,
    GUILD_TICKET: a.id,
    GUILD_BASE: a.base,
    GUILD_PROJECT_DIR: a.copy,
    GUILD_TICKET_FILE: a.ticketFile,
    GUILD_MODEL: a.header.model,
    GUILD_PLAYBOOK: a.header.playbook,
    GUILD_STATE: join(a.dir, "state"),
    GUILD_RECORDS: a.dir,
    GUILD_ATTEMPT: String(a.attempt),
    GUILD_CONFIG: configFile(),
    ...turnEnv(a.plan),
    GUILD_LOGIN_DIR: loginDir(),
    ...(store?.binds ? { GUILD_INSTALL_BINDS: JSON.stringify(store.binds) } : {}),
  };
  if (a.servers !== undefined) env.GUILD_SERVERS = a.servers;
  if (a.lint !== undefined) env.GUILD_LINT = a.lint;
  if (a.mustFix) env.GUILD_MUST_FIX = writeMustFix(a.id, a.attempt, a.mustFix);
  if (a.failure) env.GUILD_GATE_REPORT = writeGateReport(a.id, a.attempt, gateReport(a.id, a.attempt - 1, a.failure));
  return env;
}
