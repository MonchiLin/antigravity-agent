import type { ComponentProps, ReactNode } from "react";

type Native = Omit<ComponentProps<"button">, "className" | "style">;

type Look = {
  /** Main: what the user most likely wants, at most once in an area. Quiet: only text
   * until its line is pointed at. Danger: something is lost. */
  kind?: "normal" | "main" | "quiet" | "danger";
  /** For lines of a list. */
  small?: boolean;
  /** Shows that it is at work. It keeps the focus, but can't be pressed again. */
  busy?: boolean;
};

export function Button({ kind = "normal", small, busy, icon, children, onClick, ...rest }: Native & Look & {
  icon?: ReactNode;
}) {
  return (
    <button
      type="button"
      {...rest}
      className="ui-button"
      data-kind={kind}
      data-small={small || undefined}
      aria-disabled={busy || rest["aria-disabled"]}
      aria-busy={busy || undefined}
      onClick={busy ? (event) => event.preventDefault() : onClick}
    >
      {busy ? <Spinner /> : icon}
      {children}
    </button>
  );
}

/** Only an icon. The name is read aloud and shown when the pointer rests on it. */
export function IconButton({ name, small, busy, children, onClick, ...rest }: Omit<Native, "aria-label" | "title"> &
  Omit<Look, "kind"> & {
    name: string;
    children: ReactNode;
  }) {
  return (
    <button
      type="button"
      {...rest}
      className="ui-icon-button"
      data-small={small || undefined}
      title={name}
      aria-label={name}
      aria-disabled={busy || rest["aria-disabled"]}
      aria-busy={busy || undefined}
      onClick={busy ? (event) => event.preventDefault() : onClick}
    >
      {busy ? <Spinner /> : children}
    </button>
  );
}

export function Spinner() {
  return (
    <svg className="ui-spinner" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6" />
      <path d="M8 2a6 6 0 0 1 6 6" />
    </svg>
  );
}
