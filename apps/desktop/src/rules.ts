/** agy reads only this much of a rule file, and only whole lines.
 * https://antigravity.google/docs/rules#size-limits-and-token-budgets */
const MOST = 24_000;

const size = (text: string) => new TextEncoder().encode(text).length;

/** What agy leaves out of these rules: how many bytes, and where that begins. None when it
 * reads all of them. A file with Windows line ends counts them, too. */
export function leftOut(text: string, windows: boolean) {
  // Three bytes are the most a character can take, so most rules need no counting.
  if (text.length * 3 + (windows ? text.length : 0) <= MOST) return null;
  let read = 0;
  let all = 0;
  let from: number | null = null;
  let at = 0;
  for (const line of text.split(/(?<=\n)/)) {
    const bytes = size(line) + (windows && line.endsWith("\n") ? 1 : 0);
    if (from === null && all + bytes > MOST) {
      from = at;
      read = all;
    }
    all += bytes;
    at += line.length;
  }
  return from === null ? null : { bytes: all - read, from };
}
