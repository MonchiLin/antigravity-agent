import { ArrowDownWideNarrow, ExternalLink, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { backend, type Problem, toProblem } from "../backend";
import { describe, detailOf, useI18n } from "../i18n";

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
  const detail = detailOf(problem);
  return (
    <div className="problem" role="alert">
      <div>
        <p>{describe(t, problem)}</p>
        {detail && (
          <details>
            <summary>{t("details")}</summary>
            <code>{detail}</code>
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

const NOTICE_TIME = 8_000;

/** A short message at the bottom. It waits while the pointer or the keyboard is on it. */
export function NoticeBar({ notice, onClose }: { notice: Notice | null; onClose: () => void }) {
  const { t } = useI18n();
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!notice || held) return;
    const timer = setTimeout(onClose, NOTICE_TIME);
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
