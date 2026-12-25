import { useCallback, useEffect, useRef, useState } from "react";
import { backend, type Problem, type Project, type Talk, toProblem } from "./backend";

/** The same folder can be written in several ways, above all on Windows. */
export const plainPath = (path: string) => {
  const plain = path.replace(/\\/g, "/").replace(/^\/\/\?\//, "").replace(/\/+$/, "");
  return /^[a-z]:/i.test(plain) || plain.startsWith("//") ? plain.toLowerCase() : plain;
};

/** The folder that one in a working copy stands for: "app.copies/name/inside" for "app/inside". */
const originOf = (path: string) => /^(.*[^/])\.copies\/[^/]+((?:\/.*)?)$/.exec(path)?.slice(1).join("");

/** For a list of projects: each by its path, and what was found for folders so far. The
 * usage has thousands of parts, but only a few folders. */
const found = new WeakMap<Project[], { byPath: Map<string, Project>; byFolder: Map<string, Project | undefined> }>();

/** The project a folder belongs to, also when it is in one of the project's copies. */
export const projectOf = (projects: Project[], folder: string | null) => {
  if (folder === null) return undefined;
  let known = found.get(projects);
  if (!known) {
    // The first one counts, as in the list.
    const byPath = new Map([...projects].reverse().map((p) => [plainPath(p.path), p]));
    known = { byPath, byFolder: new Map() };
    found.set(projects, known);
  }
  const { byPath, byFolder } = known;
  if (!byFolder.has(folder)) {
    const path = plainPath(folder);
    const origin = originOf(path);
    byFolder.set(folder, byPath.get(path) ?? (origin === undefined ? undefined : byPath.get(origin)));
  }
  return byFolder.get(folder);
};

/** What belongs together: a project with its copies, or a folder. */
export const placeOf = (projects: Project[], folder: string) => plainPath(projectOf(projects, folder)?.path ?? folder);

export const folderName = (folder: string) => folder.split(/[\\/]/).filter(Boolean).pop() ?? folder;

/** The ID of a conversation in what was typed, or at least its first eight characters: alone,
 * or in a command such as "agy --conversation=…", which agy prints when one is closed. */
export function idIn(text: string) {
  const words = text.trim().toLowerCase().split(/[\s="'`]+/).filter(Boolean);
  const flag = words.findIndex((word) => ["--conversation", "--resume", "-r"].includes(word));
  const id = words.length === 1 ? words[0] : flag >= 0 ? words[flag + 1] : undefined;
  if (!id || id.length < 8 || id.length > 36) return null;
  const fits = (c: string, i: number) => ([8, 13, 18, 23].includes(i) ? c === "-" : /[0-9a-f]/.test(c));
  return [...id].every(fits) ? id : null;
}

/** Whether it is an ID as a whole, so nothing else can be meant. */
export const isWhole = (id: string | null) => id?.length === 36;

export const changedAt = (talk: { changed: string }) => Date.parse(talk.changed.replace(" ", "T"));

const PAUSE = 10_000;

/** The conversations of all accounts, looked at again while the window is visible. */
export function useTalks() {
  const [talks, setTalks] = useState<Talk[] | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const last = useRef("");
  const look = useCallback(
    () =>
      backend.listTalks().then(
        (list) => {
          setProblem(null);
          // Mostly nothing has changed, and then nothing has to be drawn.
          const text = JSON.stringify(list);
          if (text === last.current) return;
          last.current = text;
          setTalks(list);
        },
        (error) => setProblem(toProblem(error)),
      ),
    [],
  );
  useEffect(() => {
    const visible = () => document.visibilityState === "visible" && look();
    look();
    const timer = setInterval(visible, PAUSE);
    window.addEventListener("focus", visible);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", visible);
    };
  }, [look]);
  return { talks, problem, look };
}
