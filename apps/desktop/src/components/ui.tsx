import { Button, type Message, Note } from "@antigravity-agent/ui";
import { ExternalLink, GripVertical } from "lucide-react";
import { createContext, type PointerEvent, useEffect, useRef, useState } from "react";
import { type Bucket, backend, type Problem, toProblem } from "../backend";
import { describe, detailOf, moment, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { level, percent, wasReset } from "../quota";

/** What is left of one limit, on two lines. */
export function Limit({
  bucket,
  name,
  now,
  short,
}: {
  bucket?: Bucket;
  name: string;
  now: number;
  /** Only the day of a reset that is further away. */
  short?: boolean;
}) {
  const { t, language } = useI18n();
  if (!bucket) {
    return (
      <div className="limit" data-none>
        <span className="limit-name">{name}</span>
        <span aria-label={t("noLimit")}>–</span>
      </div>
    );
  }
  const left = percent(bucket.remaining);
  const reset = wasReset(bucket);
  const at = bucket.resetsAt ? Date.parse(bucket.resetsAt) : null;
  return (
    <div className="limit" data-level={reset ? undefined : level(bucket.remaining)}>
      <span className="limit-name">{name}</span>
      {reset ? <span>{t("resetNow")}</span> : <strong>{left}%</strong>}
      {!reset && at !== null && (
        <span className="limit-reset" title={t("resetsAt", { at: moment(language, at, now) })}>
          {short && at - now > 86_400_000
            ? new Date(at).toLocaleDateString(language, { weekday: "short" })
            : moment(language, at, now)}
        </span>
      )}
      <progress max={100} value={reset ? 0 : left} aria-label={name} />
    </div>
  );
}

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
  const [opening, setOpening] = useState(false);
  if (problem?.code !== "verify" && problem?.code !== "blocked") return null;
  const open = async () => {
    setOpening(true);
    try {
      await backend.openHelpLink(accountId);
    } catch (error) {
      onProblem(toProblem(error));
    }
    setOpening(false);
  };
  return (
    <Button small busy={opening} icon={<ExternalLink />} onClick={open}>
      {opening ? t("openingLink") : t(problem.code === "verify" ? "verifyAccount" : "appeal")}
    </Button>
  );
}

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
