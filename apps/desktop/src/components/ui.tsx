import { Button, IconButton, type Message, Note } from "@antigravity-agent/ui";
import { Check, CloudOff, Copy, ExternalLink, GripVertical } from "lucide-react";
import { createContext, type PointerEvent, useEffect, useRef, useState } from "react";
import { backend, type Problem, toProblem } from "../backend";
import { describe, detailOf, useI18n } from "../i18n";
import { usePrivate } from "../privacy";

export function ProblemNote({ problem, onDismiss }: { problem: Problem; onDismiss?: () => void }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const detail = detailOf(problem);
  return (
    <Note
      more={detail ? { label: t("details"), text: shown(detail) } : undefined}
      close={t("close")}
      onClose={onDismiss}
    >
      {shown(describe(t, problem))}
    </Note>
  );
}

/** For problems that only Google's own page can solve. */
export function HelpLink({
  problem,
  accountId,
  onProblem,
}: {
  problem: Problem | null;
  accountId: string | null;
  onProblem: (problem: Problem | null) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<"open" | "copy" | null>(null);
  const [copied, setCopied] = useState(false);
  if (problem?.code !== "verify" && problem?.code !== "blocked") return null;
  const start = async (what: "open" | "copy") => {
    setBusy(what);
    try {
      if (what === "open") await backend.openHelpLink(accountId);
      else setCopied(await backend.copyHelpLink(accountId));
    } catch (error) {
      onProblem(toProblem(error));
    }
    setBusy(null);
  };
  return (
    <span className="help-link">
      <Button small busy={busy === "open"} disabled={busy === "copy"} icon={<ExternalLink />} onClick={() => start("open")}>
        {busy === "open" ? t("openingLink") : t(problem.code === "verify" ? "verifyAccount" : "appeal")}
      </Button>
      {/* The default browser is often signed in to another account. It is said here, because
          a dialog would cover the messages of the window. */}
      <IconButton
        small
        name={t(copied ? "helpLinkCopied" : "copyHelpLink")}
        busy={busy === "copy"}
        disabled={busy === "open"}
        onClick={() => start("copy")}
      >
        {copied ? <Check /> : <Copy />}
      </IconButton>
      <span className="ui-hidden" role="status">
        {copied && t("helpLinkCopied")}
      </span>
    </span>
  );
}

/** The text of a button with a name in it. Only the name is shortened, so it always says
 * what the button does. */
export function Named({ text, name }: {
  text: "switchTo" | "useInstead" | "continueAs" | "continueInApp";
  name: string;
}) {
  const { t } = useI18n();
  // Where the name is depends on the language.
  const [before, after] = t(text, { name: "\n" }).split("\n");
  return (
    <span className="named" title={t(text, { name })}>
      {before}
      <span>{name}</span>
      {after}
    </span>
  );
}

/** Next to numbers that could not be checked for a while. Says since when, and why. */
export const Old = ({ why }: { why: string }) => (
  <span className="old" role="img" aria-label={why} title={why}>
    <CloudOff />
  </span>
);

/** Tells the user that something worked, where that isn't visible anyway. */
export const Notify = createContext<(message: Message) => void>(() => {});

/** Moves the element with `data-item` around it: by dragging, by touch, or with
 * the arrow keys. The browser's own dragging isn't used, because it doesn't work
 * together with dropping folders from outside. */
export function Grip({
  name,
  onMove,
  onDrop,
}: {
  name: string;
  onMove: (step: -1 | 1) => void;
  /** Called with the `data-id` of the item it was dropped on. */
  onDrop: (target: string) => void;
}) {
  const { t } = useI18n();
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const start = (event: PointerEvent<HTMLButtonElement>) => {
    const grip = event.currentTarget;
    const item = grip.closest<HTMLElement>("[data-item]");
    const list = grip.closest<HTMLElement>("[data-scroll]");
    if (event.button !== 0 || !item || !list) return;
    grip.setPointerCapture(event.pointerId);
    const from = { x: event.clientX, y: event.clientY, scroll: list.scrollTop };
    let at = { x: from.x, y: from.y };
    let target: HTMLElement | null = null;
    let frame = 0;

    const aim = (next: HTMLElement | null) => {
      if (target === next) return;
      target?.removeAttribute("data-drop");
      next?.setAttribute("data-drop", "");
      target = next;
    };
    const follow = () => {
      const { top, bottom } = list.getBoundingClientRect();
      if (at.y < top + 30) list.scrollTop -= 8;
      if (at.y > bottom - 30) list.scrollTop += 8;
      item.style.translate = `0 ${at.y - from.y + list.scrollTop - from.scroll}px`;
      // The item itself is always under the pointer.
      const below = document
        .elementsFromPoint(at.x, at.y)
        .map((element) => element.closest<HTMLElement>(`[data-item="${item.dataset.item}"]`))
        .find((other) => other && other !== item);
      aim(below ?? null);
      frame = requestAnimationFrame(follow);
    };
    const move = (event: globalThis.PointerEvent) => {
      at = { x: event.clientX, y: event.clientY };
      // A click that slips a little isn't a drag.
      if (!frame && Math.hypot(at.x - from.x, at.y - from.y) > 4) {
        item.setAttribute("data-dragged", "");
        frame = requestAnimationFrame(follow);
      }
    };
    const end = () => {
      cancelAnimationFrame(frame);
      aim(null);
      item.removeAttribute("data-dragged");
      item.style.translate = "";
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", end);
      document.removeEventListener("keydown", key, true);
      stop.current = null;
    };
    const up = () => {
      const id = target?.dataset.id;
      end();
      if (id) onDrop(id);
    };
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") end();
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", end);
    document.addEventListener("keydown", key, true);
    stop.current = end;
  };

  return (
    <button
      className="grip"
      title={t("moveHint")}
      aria-label={t("moveAccount", { name })}
      onPointerDown={start}
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        onMove(event.key === "ArrowUp" ? -1 : 1);
      }}
    >
      <GripVertical />
    </button>
  );
}
