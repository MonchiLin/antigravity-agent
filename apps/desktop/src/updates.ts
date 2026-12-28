import { invoke } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { Update } from "@tauri-apps/plugin-updater";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Translate } from "./i18n";

export type UpdateState =
  | { kind: "idle" | "checking" | "current" | "failed" }
  /** `failed` after an attempt to install it. */
  | { kind: "available"; update: Update; failed?: boolean }
  /** `progress` in percent, or null while the size isn't known. */
  | { kind: "downloading"; update: Update; progress: number | null }
  | { kind: "installing"; update: Update };

export function updateLabel(t: Translate, state: UpdateState) {
  if (state.kind === "installing") return t("installing");
  if (state.kind === "downloading")
    return state.progress === null ? t("downloading") : t("updateProgress", { percent: state.progress });
  return null;
}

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

  // Keep the same native resource for retries. Release it when a later check replaces it.
  const active = "update" in state ? state.update : null;
  useEffect(() => {
    return () => {
      active?.close().catch(() => {});
    };
  }, [active]);

  const search = useCallback(async (quiet: boolean) => {
    if (busy.current) return;
    busy.current = true;
    if (!quiet) setState({ kind: "checking" });
    try {
      const metadata = await invoke<ConstructorParameters<typeof Update>[0] | null>("check_update");
      if (metadata) setState({ kind: "available", update: new Update(metadata) });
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
    setState({ kind: "downloading", update, progress: null });
    let size = 0;
    let loaded = 0;
    let downloading = true;
    try {
      await update.download((event) => {
        // Ignore progress still in the IPC queue after this attempt ends.
        if (!downloading) return;
        if (event.event === "Started") size = event.data.contentLength ?? 0;
        if (event.event !== "Progress") return;
        loaded += event.data.chunkLength;
        if (size > 0)
          setState({ kind: "downloading", update, progress: Math.floor((loaded / size) * 100) });
      });
      downloading = false;
      setState({ kind: "installing", update });
      await update.install();
      await relaunch();
    } catch {
      downloading = false;
      setState({ kind: "available", update, failed: true });
    }
    busy.current = false;
  }, []);

  return { state, look: useCallback(() => search(false), [search]), install };
}
