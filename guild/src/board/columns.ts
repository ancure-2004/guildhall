/** Whether a code point is drawn two columns wide (Hangul Jamo, CJK and its punctuation, Hangul, compatibility and full-width forms, emoji). */
function isWide(c: number): boolean {
  return (
    (c >= 0x1100 && c <= 0x115f) ||
    (c >= 0x2e80 && c <= 0xa4cf) ||
    (c >= 0xac00 && c <= 0xd7a3) ||
    (c >= 0xf900 && c <= 0xfaff) ||
    (c >= 0xfe30 && c <= 0xfe6f) ||
    (c >= 0xff00 && c <= 0xff60) ||
    (c >= 0xffe0 && c <= 0xffe6) ||
    (c >= 0x1f300 && c <= 0x1faff) ||
    (c >= 0x20000 && c <= 0x3fffd)
  );
}

/** The columns one character takes. */
function charColumns(ch: string): number {
  const c = ch.codePointAt(0) ?? 0;
  if (/\p{M}/u.test(ch) || c === 0x200d || (c >= 0xfe00 && c <= 0xfe0f) || c < 0x20) return 0;
  return isWide(c) ? 2 : 1;
}

/** The columns `text` takes in a terminal: East Asian wide characters and emoji take two, combining marks and joiners none, everything else one. */
export function columns(text: string): number {
  let n = 0;
  for (const ch of text) n += charColumns(ch);
  return n;
}

/** `text` cut to at most `max` columns, with a … in place of what was cut. */
export function cutTo(text: string, max: number): string {
  if (columns(text) <= max) return text;
  let out = "";
  let used = 0;
  for (const ch of text) {
    const w = charColumns(ch);
    if (used + w > max - 1) break;
    out += ch;
    used += w;
  }
  return max > 0 ? out + "…" : "";
}

/** `text` padded with spaces on the right to `width` columns. */
export function padTo(text: string, width: number): string {
  return text + " ".repeat(Math.max(0, width - columns(text)));
}
