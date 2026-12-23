import { useCallback, useEffect, useRef, useState } from "react";
import { backend, type Problem, type Project, type Talk, toProblem } from "./backend";

/** The same folder can be written in several ways, above all on Windows. */
export const plainPath = (path: string) => {
  const plain = path.replace(/\\/g, "/").replace(/^\/\/\?\//, "").replace(/\/+$/, "");
  return /^[a-z]:/i.test(plain) || plain.startsWith("//") ? plain.toLowerCase() : plain;
};

export const projectOf = (projects: Project[], folder: string | null) => {
  const wanted = folder === null ? null : plainPath(folder);
  return wanted === null ? undefined : projects.find((p) => plainPath(p.path) === wanted);
};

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
