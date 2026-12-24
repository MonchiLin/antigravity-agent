import { type RefObject, useEffect } from "react";

export const MAC = /mac/i.test(navigator.platform);

/** How the shortcut is written on this system. "Mod" is Ctrl, or ⌘ on a Mac. */
export function shortcut(keys: string): string {
  return MAC ? keys.replace("Mod+", "⌘") : keys.replace("Mod", "Ctrl");
}

/** The combination that was pressed, as the backend wants it, or null while only
 * Ctrl, Alt and the like are down. */
export function pressed(event: { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }): string | null {
  if (!event.code || /^(Control|Alt|Shift|Meta|OS)/.test(event.code)) return null;
  return [
    event.ctrlKey && "Control",
    event.altKey && "Alt",
    event.shiftKey && "Shift",
    event.metaKey && "Super",
    event.code,
  ]
    .filter(Boolean)
    .join("+");
}

/** The same for people to read. */
export function readable(keys: string): string {
  const names: Record<string, string> = MAC
    ? { Control: "⌃", Alt: "⌥", Shift: "⇧", Super: "⌘" }
    : { Control: "Ctrl", Super: "Win" };
  return keys
    .split("+")
    .map((key) => names[key] ?? key.replace(/^(Key|Digit)/, ""))
    .join(MAC ? "" : "+");
}

/**
 * Runs the action for "Mod+K" and the like. Nothing happens while a dialog is
 * open, because it would act on something the user can't see.
 */
export function useShortcuts(actions: RefObject<Record<string, (() => void) | undefined>>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (!mod || event.altKey || event.shiftKey || event.isComposing) return;
      const keys = `Mod+${event.key.toUpperCase()}`;
      if (!(keys in actions.current)) return;
      // Also stops the browser's own, such as reloading or printing the page.
      event.preventDefault();
      if (event.repeat || document.querySelector("dialog[open]")) return;
      actions.current[keys]?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [actions]);
}
