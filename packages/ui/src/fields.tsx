import { type ComponentProps, type ReactNode, type Ref, useId, useRef } from "react";
import { IconButton } from "./Button";

type Plain<T extends "input" | "select" | "textarea"> = Omit<ComponentProps<T>, "className" | "style" | "id">;

type Around = {
  label: string;
  /** For a field whose place says what it is. The label is still read aloud. */
  hideLabel?: boolean;
  hint?: ReactNode;
  /** What is wrong, and how to put it right. */
  error?: ReactNode;
};

function Field({ label, hideLabel, hint, error, id, children }: Around & { id: string; children: ReactNode }) {
  return (
    <div className="ui-field">
      <label htmlFor={id} className={hideLabel ? "ui-hidden" : undefined}>
        {label}
      </label>
      {children}
      {hint && !error && <small id={`${id}-about`}>{hint}</small>}
      {error && (
        <small id={`${id}-about`} role="alert" data-error>
          {error}
        </small>
      )}
    </div>
  );
}

const about = (id: string, { hint, error }: Around) => ({
  id,
  "aria-describedby": hint || error ? `${id}-about` : undefined,
  "aria-invalid": error ? true : undefined,
});

export function TextField({ label, hideLabel, hint, error, ...rest }: Around & Plain<"input">) {
  const id = useId();
  const around = { label, hideLabel, hint, error };
  return (
    <Field {...around} id={id}>
      <input autoComplete="off" spellCheck={false} {...rest} {...about(id, around)} className="ui-input" />
    </Field>
  );
}

export function TextArea({ label, hideLabel, hint, error, ...rest }: Around & Plain<"textarea">) {
  const id = useId();
  const around = { label, hideLabel, hint, error };
  return (
    <Field {...around} id={id}>
      <textarea rows={3} spellCheck={false} {...rest} {...about(id, around)} className="ui-input" />
    </Field>
  );
}

/** The list of the system, so it opens and reads like any other. */
export function Select({ label, hideLabel, hint, error, children, ...rest }: Around & Plain<"select">) {
  const id = useId();
  const around = { label, hideLabel, hint, error };
  return (
    <Field {...around} id={id}>
      <span className="ui-select">
        <select {...rest} {...about(id, around)} className="ui-input">
          {children}
        </select>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
        </svg>
      </span>
    </Field>
  );
}

/** A list behind an icon, for what is rarely changed. The icon has a colour while it
 * isn't at its first choice. */
export function IconSelect<T extends string>({ label, icon, value, options, onChange }: {
  label: string;
  icon: ReactNode;
  value: T;
  options: { id: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    // The real list lies over the icon, so it opens and reads like any other.
    <span className="ui-icon-button ui-icon-select" title={label} data-active={value !== options[0].id || undefined}>
      {icon}
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </span>
  );
}

/** Escape and the button at the end empty it. */
export function SearchField({ label, clear, value, onChange, ref, title }: {
  label: string;
  /** The name of the button that empties the field. */
  clear: string;
  value: string;
  onChange: (value: string) => void;
  ref?: Ref<HTMLInputElement>;
  title?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <div className="ui-search" ref={box}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="7" cy="7" r="4.5" />
        <path d="m10.5 10.5 3 3" />
      </svg>
      <input
        ref={ref}
        type="search"
        className="ui-input"
        autoComplete="off"
        spellCheck={false}
        aria-label={label}
        placeholder={label}
        title={title}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !value) return;
          event.stopPropagation();
          onChange("");
        }}
      />
      {value && (
        <IconButton
          small
          name={clear}
          onClick={() => {
            onChange("");
            box.current?.querySelector("input")?.focus();
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="m4.5 4.5 7 7m0-7-7 7" />
          </svg>
        </IconButton>
      )}
    </div>
  );
}
