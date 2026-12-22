import { ArrowDownWideNarrow, Ellipsis, ExternalLink, GripVertical, X } from "lucide-react";
import {
  createContext,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { backend, type Problem, toProblem } from "../backend";
import { describe, detailOf, useI18n } from "../i18n";
import { usePrivate } from "../privacy";

export function Dialog({
  title,
  busy = false,
  onClose,
  children,
}: {
  title: string;
  /** Keeps the dialog open while something can't be interrupted. */
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // The browser picks the close button. React's autoFocus runs too early,
    // while the dialog is still hidden.
    dialog?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-button" aria-label={t("close")} disabled={busy} onClick={onClose}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function ProblemNote({ problem, onDismiss }: { problem: Problem; onDismiss?: () => void }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const detail = detailOf(problem);
  return (
    <div className="problem" role="alert">
      <div>
        <p>{shown(describe(t, problem))}</p>
        {detail && (
          <details>
            <summary>{t("details")}</summary>
            <code>{shown(detail)}</code>
          </details>
        )}
      </div>
      {onDismiss && (
        <button className="icon-button" aria-label={t("close")} onClick={onDismiss}>
          <X />
        </button>
      )}
    </div>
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
    <button type="button" className="button" disabled={opening} onClick={open}>
      <ExternalLink />
      {opening ? t("openingLink") : t(problem.code === "verify" ? "verifyAccount" : "appeal")}
    </button>
  );
}

export type Notice = { text: string; undo?: () => void };

/** Tells the user that something worked, where that isn't visible anyway. */
export const Notify = createContext<(notice: Notice) => void>(() => {});

const NOTICE_TIME = 8_000;
/** With nothing to click there is no reason to stay longer than it takes to read. */
const SHORT_NOTICE_TIME = 4_000;

/** A short message at the bottom. It waits while the pointer or the keyboard is on it. */
export function NoticeBar({ notice, onClose }: { notice: Notice | null; onClose: () => void }) {
  const { t } = useI18n();
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!notice || held) return;
    const timer = setTimeout(onClose, notice.undo ? NOTICE_TIME : SHORT_NOTICE_TIME);
    return () => clearTimeout(timer);
  }, [notice, held, onClose]);
  useEffect(() => {
    const undo = notice?.undo;
    if (!undo) return;
    const onKey = (event: KeyboardEvent) => {
      const typing = (event.target as Element).closest("input, textarea");
      if (event.key.toLowerCase() !== "z" || !(event.ctrlKey || event.metaKey) || event.shiftKey || typing) return;
      event.preventDefault();
      undo();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [notice, onClose]);
  // It is gone together with whatever was holding it.
  useEffect(() => {
    if (!notice) setHeld(false);
  }, [notice]);
  return (
    // Always present, because screen readers only announce changes inside a known region.
    <div className="notices" role="status">
      {notice && (
        <div
          className="toast"
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
        >
          <span>{notice.text}</span>
          {notice.undo && (
            <button
              className="button"
              onClick={() => {
                notice.undo?.();
                onClose();
              }}
            >
              {t("undo")}
            </button>
          )}
          <button className="icon-button" aria-label={t("close")} onClick={onClose}>
            <X />
          </button>
        </div>
      )}
    </div>
  );
}

export type MenuItem = {
  label: string;
  icon: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

/** A button with a list of actions. The list also opens by right-clicking `area`. */
export function Menu({
  label,
  items,
  area,
}: {
  label: string;
  items: (MenuItem | false | null | "")[];
  area: RefObject<HTMLElement | null>;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = (refocus: boolean) => {
    setAt(null);
    if (refocus) button.current?.focus();
  };

  useEffect(() => {
    const element = area.current;
    const open = (event: MouseEvent) => {
      // Text fields keep the system's own menu.
      if ((event.target as Element).closest("input, textarea, dialog")) return;
      event.preventDefault();
      setAt({ x: event.clientX, y: event.clientY });
    };
    element?.addEventListener("contextmenu", open);
    return () => element?.removeEventListener("contextmenu", open);
  }, [area]);

  useLayoutEffect(() => {
    const menu = list.current;
    if (!at || !menu) return;
    menu.showPopover();
    // Kept inside the window.
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(at.x, innerWidth - width - 8))}px`;
    menu.style.top = `${at.y + height + 8 > innerHeight ? Math.max(8, at.y - height) : at.y}px`;
    menu.querySelector("button")?.focus();
  }, [at]);

  const step = (by: number) => {
    const all = [...(list.current?.querySelectorAll("button:enabled") ?? [])] as HTMLElement[];
    const now = all.indexOf(document.activeElement as HTMLElement);
    all[(now + by + all.length) % all.length]?.focus();
  };

  return (
    <>
      <button
        ref={button}
        className="icon-button"
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        onClick={(event) => {
          const { right, bottom } = event.currentTarget.getBoundingClientRect();
          setAt({ x: right, y: bottom + 2 });
        }}
      >
        <Ellipsis />
      </button>
      {at && (
        <div
          ref={list}
          className="menu"
          role="menu"
          aria-label={label}
          popover="auto"
          onToggle={(event) => event.newState === "closed" && setAt(null)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") step(1);
            else if (event.key === "ArrowUp") step(-1);
            else if (event.key === "Escape" || event.key === "Tab") close(true);
            else return;
            event.preventDefault();
          }}
        >
          {items.filter((item) => !!item).map(({ label, icon, danger, disabled, onSelect }) => (
            <button
              key={label}
              role="menuitem"
              tabIndex={-1}
              className={danger ? "danger" : undefined}
              disabled={disabled}
              onClick={() => {
                close(true);
                onSelect();
              }}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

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
    // In a small window both lists scroll together, in the element around them.
    const inner = grip.closest<HTMLElement>(".scroll");
    const list =
      inner && getComputedStyle(inner).overflowY === "visible"
        ? inner.closest<HTMLElement>(".columns")
        : inner;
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
      const below = document
        .elementFromPoint(at.x, at.y)
        ?.closest<HTMLElement>(`[data-item="${item.dataset.item}"]`);
      aim(below && below !== item ? below : null);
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

/** An icon that opens the system's list of choices. */
export function OrderMenu<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  const { t } = useI18n();
  return (
    <span className="icon-button order" data-active={value !== options[0]?.[0] || undefined}>
      <ArrowDownWideNarrow />
      <select
        title={t("order")}
        aria-label={t("order")}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
    </span>
  );
}

export function Check({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}
