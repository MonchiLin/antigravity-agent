import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button, IconButton } from "./Button";

const Cross = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="m4.5 4.5 7 7m0-7-7 7" />
  </svg>
);

/** Opens above everything else, keeps the focus, and gives it back when it closes. */
function useModal() {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    const from = document.activeElement;
    dialog?.showModal();
    // The browser picks the close button. React's autoFocus runs too early, while the
    // dialog is still hidden.
    dialog?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      dialog?.close();
      if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}

/** Give what should have the focus at first a data-autofocus attribute. */
export function Dialog({ title, close, busy, wide, actions, onClose, children }: {
  title: string;
  /** For long texts. */
  wide?: boolean;
  /** The name of the button that closes it. */
  close: string;
  /** Keeps it open while something can't be interrupted. */
  busy?: boolean;
  /** At the end, with the main one last. */
  actions?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const ref = useModal();
  return (
    <dialog
      ref={ref}
      className="ui-dialog"
      data-wide={wide || undefined}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      // Chrome closes a dialog on the second Escape without asking.
      onKeyDown={(event) => event.key === "Escape" && busy && event.preventDefault()}
    >
      <header>
        <h2 id={id}>{title}</h2>
        <IconButton small name={close} disabled={busy} onClick={onClose}>
          <Cross />
        </IconButton>
      </header>
      <div>{children}</div>
      {actions && <footer>{actions}</footer>}
    </dialog>
  );
}

export type MenuItem = {
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

/** A button with a list of actions. The list also opens with a right click in the area. */
export function Menu({ label, items, area, small }: {
  label: string;
  items: (MenuItem | false | null | "" | undefined)[];
  area?: RefObject<HTMLElement | null>;
  small?: boolean;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number; end?: boolean } | null>(null);
  const close = (refocus: boolean) => {
    setAt(null);
    if (refocus) button.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    const element = area?.current;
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
    const { width, height } = menu.getBoundingClientRect();
    const x = at.end ? at.x - width : at.x;
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`;
    menu.style.top = `${at.y + height + 8 > innerHeight ? Math.max(8, at.y - height) : at.y}px`;
    menu.querySelector<HTMLElement>("button:enabled")?.focus();
  }, [at]);

  const move = (event: KeyboardEvent) => {
    const all = [...(list.current?.querySelectorAll<HTMLElement>("button:enabled") ?? [])];
    const now = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: now + 1, ArrowUp: now - 1, Home: 0, End: -1 }[event.key];
    if (to !== undefined) all[(to + all.length) % all.length]?.focus();
    else if (event.key === "Escape" || event.key === "Tab") close(true);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      <IconButton
        ref={button}
        small={small}
        name={label}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        onClick={(event) => {
          const { right, bottom } = event.currentTarget.getBoundingClientRect();
          setAt({ x: right, y: bottom + 4, end: true });
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3.5 8h.01M8 8h.01M12.5 8h.01" strokeWidth="2.2" />
        </svg>
      </IconButton>
      {at && (
        <div
          ref={list}
          className="ui-menu"
          role="menu"
          aria-label={label}
          popover="auto"
          onToggle={(event) => event.newState === "closed" && setAt(null)}
          onKeyDown={move}
        >
          {items.filter((item) => !!item).map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              data-danger={item.danger || undefined}
              disabled={item.disabled}
              onClick={() => {
                close(true);
                item.onSelect();
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export type Message = { text: string; undo?: () => void };

const LONG = 8_000;
/** With nothing to press there is no reason to stay longer than it takes to read. */
const SHORT = 4_000;

/** Says at the bottom that something worked. It stays while the pointer or the focus is
 * on it. Ctrl+Z does the same as its button. */
export function Messages({ message, undo, close, onClose }: {
  message: Message | null;
  /** The names of its buttons. */
  undo: string;
  close: string;
  onClose: () => void;
}) {
  const [held, setHeld] = useState(false);
  const done = useRef(onClose);
  done.current = onClose;
  useEffect(() => {
    if (!message) setHeld(false);
    if (!message || held) return;
    const timer = setTimeout(() => done.current(), message.undo ? LONG : SHORT);
    return () => clearTimeout(timer);
  }, [message, held]);
  useEffect(() => {
    const back = message?.undo;
    if (!back) return;
    const press = (event: globalThis.KeyboardEvent) => {
      const typing = event.target instanceof Element && event.target.closest("input, textarea");
      if (event.key.toLowerCase() !== "z" || !(event.ctrlKey || event.metaKey) || event.shiftKey || typing) return;
      event.preventDefault();
      back();
      done.current();
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, [message]);
  return (
    // Always there, because screen readers only announce changes in what they know.
    <div className="ui-messages" role="status">
      {message && (
        <div
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
        >
          <span>{message.text}</span>
          {message.undo && (
            <Button
              small
              onClick={() => {
                message.undo?.();
                onClose();
              }}
            >
              {undo}
            </Button>
          )}
          <IconButton small name={close} onClick={onClose}>
            <Cross />
          </IconButton>
        </div>
      )}
    </div>
  );
}

/** Something didn't work, or needs care. Says what happened, and what can be done. */
export function Note({ kind = "problem", title, action, more, close, onClose, children }: {
  kind?: "problem" | "care";
  title?: ReactNode;
  action?: ReactNode;
  /** Technical details, folded at first. */
  more?: { label: string; text: string };
  close?: string;
  onClose?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="ui-note" data-kind={kind} role={kind === "problem" ? "alert" : undefined}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6" />
        <path d="M8 5v3.5M8 11h.01" />
      </svg>
      {/* Without room next to the text, the button is below it. */}
      <div>
        <div>
          {title && <strong>{title}</strong>}
          <p>{children}</p>
          {more && (
            <details>
              <summary>{more.label}</summary>
              <code>{more.text}</code>
            </details>
          )}
        </div>
        {action}
      </div>
      {onClose && close && (
        <IconButton small name={close} onClick={onClose}>
          <Cross />
        </IconButton>
      )}
    </div>
  );
}

export type Command = {
  id: string;
  icon?: ReactNode;
  title: string;
  /** Under the title. */
  about?: ReactNode;
  /** At the end of the line. */
  hint?: ReactNode;
  run: () => void;
};

/** A field with a list that changes while typing. What is in the list is up to the
 * caller. */
export function CommandPalette({ label, placeholder, text, groups, status, onText, onClose }: {
  label: string;
  placeholder: string;
  text: string;
  groups: { id: string; title: string; commands: Command[] }[];
  /** At the bottom: how to use it, or that nothing was found. */
  status?: ReactNode;
  onText: (text: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const ref = useModal();
  const list = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState(0);
  const all = groups.flatMap((group) => group.commands);
  const current = Math.min(chosen, all.length - 1);
  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [current, groups]);
  const start = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    command.run();
  };
  let next = 0;
  return (
    <dialog
      ref={ref}
      className="ui-palette"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A press beside it lands on the dialog itself.
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div>
        <label>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="7" cy="7" r="4.5" />
            <path d="m10.5 10.5 3 3" />
          </svg>
          <input
            data-autofocus=""
            role="combobox"
            aria-label={label}
            aria-expanded="true"
            aria-controls={id}
            aria-activedescendant={all[current] ? `${id}-${current}` : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder={placeholder}
            value={text}
            onChange={(event) => {
              onText(event.target.value);
              setChosen(0);
            }}
            onKeyDown={(event) => {
              // Enter and the arrows belong to the list of characters then.
              if (event.nativeEvent.isComposing) return;
              const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
              if (by && all.length > 0) setChosen((current + by + all.length) % all.length);
              else if (event.key === "Enter") start(all[current]);
              else return;
              event.preventDefault();
            }}
          />
        </label>
        <div ref={list} id={id} role="listbox" aria-label={label}>
          {groups.map((group) => (
            <div key={group.id} role="group" aria-label={group.title}>
              <h3 aria-hidden="true">{group.title}</h3>
              {group.commands.map((command) => {
                const place = next++;
                return (
                  <div
                    key={command.id}
                    id={`${id}-${place}`}
                    role="option"
                    aria-selected={place === current}
                    // Only a real move: the list also moves under a pointer that rests.
                    onPointerMove={() => place !== current && setChosen(place)}
                    onClick={() => start(command)}
                  >
                    {command.icon}
                    <span>
                      <span>{command.title}</span>
                      {command.about && <small>{command.about}</small>}
                    </span>
                    {command.hint && <small>{command.hint}</small>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <footer role="status">{status}</footer>
      </div>
    </dialog>
  );
}
