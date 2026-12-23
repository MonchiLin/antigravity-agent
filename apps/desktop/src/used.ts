import { useEffect, useState } from "react";
import { backend, type Used } from "./backend";
import { useShell } from "./shell";

/** What all accounts used. Looked at again after each check of the quota, and when the
 * user comes back to the window. */
export function useUsed() {
  const { state } = useShell();
  const [used, setUsed] = useState<Used[]>([]);
  const checked = Math.max(0, ...state.accounts.map((a) => a.quota?.updatedAt ?? 0));
  // biome-ignore lint: a check means that something was used
  useEffect(() => {
    const look = () => {
      backend.tokenUsage().then(setUsed, () => {});
    };
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [checked]);
  return used;
}
