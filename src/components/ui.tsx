import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import type { Problem } from "../backend";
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
