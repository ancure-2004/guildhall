/** The prompt a Cloud Worker starts with (Day 6 tickets C2-1c, C3.1; ADR 0010): Role, Playbook, the Issue to read, and on a later Attempt the Gate report. */
export function buildPrompt(roleText: string, playbookText: string, issue: string, repo: string, ticket: string, reportText?: string): string {
  const instructions = [
    `Read Issue #${issue} of ${repo} and do what it says.`,
    `Work on branch guild/${ticket} from main. Push after each working step. Push no other branch.`,
    "Start with the Seam test: once it fails for the right reason, commit and push it, within your first 10 minutes.",
    `End with your FOUND section, then the line GUILD-DONE.`,
  ].join("\n");
  const sections = [roleText.trim(), playbookText.trim(), instructions];
  if (reportText !== undefined && reportText.trim() !== "") {
    sections.push(reportText.trim());
  }
  return sections.join("\n\n");
}
