export type DiffLine = { kind: "same" | "gone" | "new" | "skipped"; text: string };

/** Unchanged lines that stay around a change. */
const AROUND = 2;
/** More than this would take long to compare, and nobody reads it here. */
const MOST = 400;

/** The lines that went and came, with a few unchanged ones around them. */
export function diff(before: string, after: string): DiffLine[] {
  const split = (text: string) => (text === "" ? [] : text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n"));
  const [old, now] = [split(before), split(after)];
  let start = 0;
  while (start < Math.min(old.length, now.length) && old[start] === now[start]) start++;
  let end = 0;
  while (end < Math.min(old.length, now.length) - start && old[old.length - 1 - end] === now[now.length - 1 - end]) end++;
  const middle = compare(old.slice(start, old.length - end), now.slice(start, now.length - end));
  const same = (text: string): DiffLine => ({ kind: "same", text });
  const all = [...old.slice(0, start).map(same), ...middle, ...old.slice(old.length - end).map(same)];
  const near = all.map((_, i) => all.slice(Math.max(0, i - AROUND), i + AROUND + 1).some((line) => line.kind !== "same"));
  const list: DiffLine[] = [];
  all.forEach((line, i) => {
    if (near[i]) list.push(line);
    else if (list.at(-1)?.kind !== "skipped") list.push({ kind: "skipped", text: "" });
  });
  return list;
}

/** The same out of what git writes. */
export function fromGit(text: string): DiffLine[] {
  const kinds = { "+": "new", "-": "gone", " ": "same" } as const;
  return text
    .split("\n")
    .filter((line, i) => line !== "" && !(i === 0 && line.startsWith("@@ ")) && !line.startsWith("\\"))
    .map((line) =>
      line.startsWith("@@ ")
        ? { kind: "skipped", text: "" }
        : { kind: kinds[line[0] as keyof typeof kinds] ?? "same", text: line.slice(1).replace(/\r$/, "") },
    );
}

function compare(old: string[], now: string[]): DiffLine[] {
  const gone = (text: string): DiffLine => ({ kind: "gone", text });
  const come = (text: string): DiffLine => ({ kind: "new", text });
  if (old.length === 0 || now.length === 0 || old.length > MOST || now.length > MOST)
    return [...old.map(gone), ...now.map(come)];
  // How many lines two rests have in common, from the end.
  const common = Array.from({ length: old.length + 1 }, () => new Uint16Array(now.length + 1));
  for (let i = old.length - 1; i >= 0; i--)
    for (let k = now.length - 1; k >= 0; k--)
      common[i][k] = old[i] === now[k] ? common[i + 1][k + 1] + 1 : Math.max(common[i + 1][k], common[i][k + 1]);
  const list: DiffLine[] = [];
  let [i, k] = [0, 0];
  while (i < old.length || k < now.length) {
    if (i < old.length && k < now.length && old[i] === now[k]) {
      list.push({ kind: "same", text: old[i++] });
      k++;
    } else if (i < old.length && (k === now.length || common[i + 1][k] >= common[i][k + 1])) list.push(gone(old[i++]));
    else list.push(come(now[k++]));
  }
  return list;
}
