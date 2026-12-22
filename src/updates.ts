import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useCallback, useEffect, useRef, useState } from "react";

export type UpdateState =
  | { kind: "idle" | "checking" | "current" | "failed" }
  /** `failed` after an attempt to install it. */
  | { kind: "available"; update: Update; failed?: boolean }
  /** `progress` in percent, or null while the size isn't known. */
  | { kind: "installing"; update: Update; progress: number | null };

export type Updates = {
  state: UpdateState;
  look: () => Promise<void>;
  install: (update: Update) => Promise<void>;
};

const FIRST = 20_000;
const EVERY = 24 * 60 * 60 * 1000;

/** Looks for a new version of this app, by itself once a day if wanted. */
export function useUpdates(automatic: boolean): Updates {
  const [state, setState] = useState<UpdateState>({ kind: "idle" });
  const busy = useRef(false);

  const search = useCallback(async (quiet: boolean) => {
    if (busy.current) return;
    busy.current = true;
    if (!quiet) setState({ kind: "checking" });
    try {
      const update = await check();
      if (update) setState({ kind: "available", update });
      else if (!quiet) setState({ kind: "current" });
    } catch {
      // Nobody asked, so there is nobody to tell.
      if (!quiet) setState({ kind: "failed" });
    }
    busy.current = false;
  }, []);

  useEffect(() => {
    if (!automatic) return;
    const first = setTimeout(() => search(true), FIRST);
    const again = setInterval(() => search(true), EVERY);
    return () => {
      clearTimeout(first);
      clearInterval(again);
    };
  }, [automatic, search]);

  const install = useCallback(async (update: Update) => {
    if (busy.current) return;
    busy.current = true;
    setState({ kind: "installing", update, progress: null });
    let size = 0;
    let loaded = 0;
    try {
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") size = event.data.contentLength ?? 0;
        if (event.event !== "Progress") return;
        loaded += event.data.chunkLength;
        if (size > 0)
          setState({ kind: "installing", update, progress: Math.floor((loaded / size) * 100) });
      });
      await relaunch();
    } catch {
      setState({ kind: "available", update, failed: true });
    }
    busy.current = false;
  }, []);

  return { state, look: useCallback(() => search(false), [search]), install };
}
