import { ArrowDownWideNarrow, ArrowLeft, Ellipsis, ExternalLink, GripVertical, Search, X } from "lucide-react";
import {
  createContext,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type Bucket, backend, type Problem, toProblem } from "../backend";
import { describe, detailOf, moment, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { level, percent, wasReset } from "../quota";
import { shortcut } from "../shortcuts";

/** A page with its title and actions, which stay while the rest scrolls. */
export function Page({
  title,
  lead,
  onBack,
  actions,
  whole,
  children,
}: {
  title: ReactNode;
  /** A line under the title. */
  lead?: ReactNode;
  onBack?: { label: string; go: () => void };
  actions?: ReactNode;
  /** The content fills the page and scrolls by itself. */
  whole?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="page" data-whole={whole || undefined}>
      <header>
        {onBack && (
          <button
            className="icon-button"
            title={onBack.label}
            aria-label={onBack.label}
            onClick={onBack.go}
          >
            <ArrowLeft />
          </button>
        )}
        <div className="title">
          <h1 id="page-title" tabIndex={-1}>
            {title}
          </h1>
          {lead && <p>{lead}</p>}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </header>
      <div className="page-body" data-scroll={whole ? undefined : ""}>
        {children}
      </div>
    </main>
  );
}

/** One choice out of a few, all of them visible. */
export function Segments<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map(({ id, label }) => (
        <button key={id} aria-pressed={id === value} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export type Tab<T extends string> = { id: T; label: string };

/** Parts of one page. The arrow keys go from one to the next. */
export function Tabs<T extends string>({
  label,
  value,
  tabs,
  onChange,
}: {
  label: string;
  value: T;
  tabs: Tab<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map(({ id, label }, index) => (
        <button
          key={id}
          role="tab"
          id={`tab-${id}`}
          aria-selected={id === value}
          aria-controls="tab-panel"
          tabIndex={id === value ? 0 : -1}
          onClick={() => onChange(id)}
          onKeyDown={(event) => {
            const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            if (!step) return;
            const next = (index + step + tabs.length) % tabs.length;
            onChange(tabs[next].id);
            (event.currentTarget.parentElement?.children[next] as HTMLElement).focus();
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function SearchField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className="search">
      <Search />
      <input
        ref={field}
        id="page-search"
        type="search"
        title={`${label} (${shortcut("Mod+F")})`}
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && onChange("")}
      />
      {value && (
        <button
          className="icon-button"
          aria-label={t("clearSearch")}
          onClick={() => {
            onChange("");
            field.current?.focus();
          }}
        >
          <X />
        </button>
      )}
    </div>
  );
}

/** A number that matters, over its name. */
export function Figure({ name, value, hint }: { name: string; value: string; hint?: string }) {
  // The unit behind a short number is read after it, so it is smaller.
  const [, number, unit] = /^(.*\d)(\D*)$/.exec(value) ?? ["", value, ""];
  return (
    <div>
      <dt>{name}</dt>
      <dd title={hint}>
        {number}
        {unit && <small>{unit}</small>}
      </dd>
    </div>
  );
}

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

/** A labelled line in the settings, with its control at the end. */
export function Setting({
  label,
  hint,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="setting">
      <div>
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      {children}
    </div>
  );
}

/** Something that is on or off and takes effect at once. */
export function Toggle({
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
    <label className="setting">
      <div>
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/** Text that is saved when the user leaves the field or presses Enter. Escape goes back
 * to what was saved. */
export function SavedText({
  value,
  required,
  lines,
  onSave,
  ...rest
}: {
  value: string;
  required?: boolean;
  /** More than one line. */
  lines?: number;
  onSave: (value: string) => void;
  type?: string;
  placeholder?: string;
  maxLength?: number;
  "aria-label"?: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const done = () => {
    const next = text.trim();
    if (required && !next) setText(value);
    else if (next !== value) onSave(next);
  };
  const props = {
    ...rest,
    value: text,
    autoComplete: "off",
    spellCheck: false,
    onChange: (event: { target: { value: string } }) => setText(event.target.value),
    onBlur: done,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "Escape") setText(value);
      if (event.key === "Enter" && !lines && !event.nativeEvent.isComposing) event.currentTarget.blur();
    },
  };
  return lines ? <textarea rows={lines} {...props} /> : <input {...props} />;
}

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
    const onKey = (event: globalThis.KeyboardEvent) => {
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
