import { useCallback, useEffect, useRef, useState } from "react";
import { backend, type Problem, type Project, type Talk, toProblem } from "./backend";

/** The same folder can be written in several ways, above all on Windows. */
export const plainPath = (path: string) => {
  const plain = path.replace(/\\/g, "/").replace(/^\/\/\?\//, "").replace(/\/+$/, "");
  return /^[a-z]:/i.test(plain) || plain.startsWith("//") ? plain.toLowerCase() : plain;
};

/** The folder that one in a working copy stands for: "app.copies/name/inside" for "app/inside". */
const originOf = (path: string) => /^(.*[^/])\.copies\/[^/]+((?:\/.*)?)$/.exec(path)?.slice(1).join("");

/** The project a folder belongs to, also when it is in one of the project's copies. */
export const projectOf = (projects: Project[], folder: string | null) => {
  if (folder === null) return undefined;
  const at = (path: string | undefined) => projects.find((p) => plainPath(p.path) === path);
  const path = plainPath(folder);
  return at(path) ?? at(originOf(path));
};

/** What belongs together: a project with its copies, or a folder. */
export const placeOf = (projects: Project[], folder: string) => plainPath(projectOf(projects, folder)?.path ?? folder);

export const folderName = (folder: string) => folder.split(/[\\/]/).filter(Boolean).pop() ?? folder;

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
