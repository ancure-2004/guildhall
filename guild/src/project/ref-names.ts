/** What a Ticket id must look like to be used in a branch name, a ref and a refspec (delivery/git.ts, follow-up.ts, ticket.ts). */
const SAFE_REF_PART = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Whether `id` can be used in `guild/<id>`: letters, digits, `.`, `_`, `-`, not starting with a symbol, no `..`, not ending in `.lock`. */
export function isSafeRefPart(id: string): boolean {
  return SAFE_REF_PART.test(id) && !id.includes("..") && !id.endsWith(".lock");
}
