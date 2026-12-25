import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
} from "react";
import { IconButton } from "./Button";

/** The window: the way to the pages, and the page. */
export function Frame({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  return (
    <div className="ui-frame">
      {sidebar}
      {children}
    </div>
  );
}

export function Sidebar({ label, foot, children }: { label: string; foot?: ReactNode; children: ReactNode }) {
  return (
    <nav className="ui-sidebar" aria-label={label}>
      {children}
      {foot && <div className="ui-sidebar-foot">{foot}</div>}
    </nav>
  );
}

/** A heading in the sidebar with what belongs to it. Its list scrolls by itself. */
export function SidebarGroup({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="ui-sidebar-group" aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}</h2>
        {action}
      </header>
      <div>{children}</div>
    </section>
  );
}

/** Opens the command palette. */
export function SidebarSearch({ name, text, keys, onClick }: {
  name: string;
  /** What is seen, while there is room. */
  text: string;
  keys: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="ui-sidebar-item ui-sidebar-search" title={`${name} (${keys})`} aria-label={name} onClick={onClick}>
      <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <circle cx="7" cy="7" r="4.5" />
        <path d="m10.5 10.5 3 3" />
      </svg>
      <span>{text}</span>
      <kbd className="ui-sidebar-end">{keys}</kbd>
    </button>
  );
}

/** In a narrow window only the icon is left, so the name is always given. */
export function SidebarItem({ name, about, icon, end, count, current, pressed, onClick }: {
  name: string;
  /** Read aloud and shown after the name, for what the end only shows. */
  about?: string;
  icon: ReactNode;
  /** At the end of the line. Gone in a narrow window. */
  end?: ReactNode;
  /** What waits there. Stays in a narrow window. */
  count?: number;
  current?: boolean;
  /** For something that is on or off. */
  pressed?: boolean;
  onClick: () => void;
}) {
  const full = about ? `${name}, ${about}` : name;
  return (
    <button
      type="button"
      className="ui-sidebar-item"
      title={full}
      aria-label={full}
      aria-current={current ? "page" : undefined}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {icon}
      <span>{name}</span>
      {end && <span className="ui-sidebar-end">{end}</span>}
      {!!count && <b>{count}</b>}
    </button>
  );
}

/** A page with its title and actions, which stay while the rest scrolls. Details open
 * next to the content. */
export function Page({ title, lead, back, actions, details, reading, children }: {
  title: ReactNode;
  lead?: ReactNode;
  back?: ReactNode;
  actions?: ReactNode;
  details?: ReactNode;
  /** The details are what is read, so they get most of the room. */
  reading?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="ui-page" data-details={details ? (reading ? "reading" : "") : undefined}>
      <header>
        {back}
        <h1 tabIndex={-1}>{title}</h1>
        {lead && <p>{lead}</p>}
        {actions && <div>{actions}</div>}
      </header>
      <div className="ui-page-body" data-scroll="">
        {children}
      </div>
      {details}
    </main>
  );
}

/** What was chosen in a list. Escape closes it, and the focus goes back to where it
 * was opened. */
export function Details({ title, lead, picture, actions, close, onClose, ref, children }: {
  title: string;
  lead?: ReactNode;
  picture?: ReactNode;
  /** Stay in sight while the rest scrolls. */
  actions?: ReactNode;
  ref?: Ref<HTMLElement>;
  /** The name of the button that closes it. */
  close: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const done = useRef(onClose);
  done.current = onClose;
  useEffect(() => {
    const from = document.activeElement;
    const escape = (event: globalThis.KeyboardEvent) => {
      // Something above it, such as a menu, closes first.
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open], [popover]:popover-open")) return;
      done.current();
    };
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("keydown", escape);
      // Only when it was in the details. Whoever opened something else is there already.
      if (document.activeElement !== document.body) return;
      if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
    };
  }, []);
  return (
    <aside ref={ref} className="ui-details" aria-labelledby={id}>
      <header>
        {picture}
        <div>
          <h2 id={id}>{title}</h2>
          {lead && <p>{lead}</p>}
        </div>
        <IconButton small name={close} onClick={onClose}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="m4.5 4.5 7 7m0-7-7 7" />
          </svg>
        </IconButton>
      </header>
      {actions && <div className="ui-details-actions">{actions}</div>}
      <div data-scroll="">{children}</div>
    </aside>
  );
}

/** Things that belong together, under a heading that stays while they scroll. */
export function Group({ title, count, action, need, children }: {
  title: ReactNode;
  count?: ReactNode;
  action?: ReactNode;
  /** They wait for the user. */
  need?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="ui-group" data-need={need || undefined} aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}</h2>
        {count !== undefined && <span>{count}</span>}
        {action && <div>{action}</div>}
      </header>
      {children}
    </section>
  );
}

/** Settings that belong together. In a wide page their heading is next to them. */
export function Options({ title, label, hint, children }: {
  title?: string;
  /** Read aloud when there is nothing else on the page that needs a heading. */
  label?: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="ui-options" aria-label={title ? undefined : label} aria-labelledby={title ? id : undefined}>
      <div data-plain={title ? undefined : ""}>
        {title && (
          <header>
            <h2 id={id}>{title}</h2>
            {hint && <p>{hint}</p>}
          </header>
        )}
        <div>{children}</div>
      </div>
    </section>
  );
}

/** One setting with its control at the end. A Switch has its own label and needs none. */
export function Option({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="ui-option">
      <div>
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      {children && <div>{children}</div>}
    </div>
  );
}

export type Column = {
  id: string;
  /** Above the column. */
  title?: ReactNode;
  /** As in grid-template-columns. */
  width: string;
  end?: boolean;
  /** Only shown while the list is at least this wide, in pixels. */
  from?: Width;
};
/** A style sheet can't take these from a property, so there are only a few. */
export type Width = 360 | 440 | 600 | 760 | 900;

const step = (event: KeyboardEvent<HTMLElement>) => {
  const by = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[event.key];
  const at = (event.target as HTMLElement).closest(".ui-line-open");
  if (by === undefined || !at) return;
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>(".ui-line-open")];
  const next = all[Math.min(all.length - 1, Math.max(0, all.indexOf(at as HTMLElement) + by))];
  event.preventDefault();
  next.focus();
  next.scrollIntoView({ block: "nearest" });
};

/** Lines with the same columns. The arrow keys go from line to line. */
export function List({ label, columns, tall, raised, children }: {
  label: string;
  columns: Column[];
  /** For lines with two rows of text. */
  tall?: boolean;
  /** In a wide list the names of the columns are next to the heading of its group, if the last
   * column has none. The button of the group is above that one. */
  raised?: boolean;
  children: ReactNode;
}) {
  const style: Record<string, string> = {};
  for (const width of [0, 360, 440, 600, 760, 900]) {
    style[`--from-${width}`] = columns
      .filter((column) => (column.from ?? 0) <= width)
      .map((column) => column.width)
      .join(" ");
  }
  return (
    <div
      className="ui-list"
      data-tall={tall || undefined}
      data-raised={(raised && !columns.at(-1)?.title) || undefined}
      style={style as CSSProperties}
      onKeyDown={step}
    >
      {columns.some((column) => column.title) && (
        <div className="ui-list-head" aria-hidden="true">
          {columns.map((column) => (
            <span key={column.id} data-end={column.end || undefined} data-from={column.from}>
              {column.title}
            </span>
          ))}
        </div>
      )}
      <ul aria-label={label}>{children}</ul>
    </div>
  );
}

/** A click on a text with a title is meant for the line, as next to it. */
const pass = (event: MouseEvent<HTMLElement>) => {
  const at = event.target as HTMLElement;
  if (at.closest("button, a, input, select, label")) return;
  event.currentTarget.querySelector<HTMLElement>(":scope > .ui-line-open")?.click();
};

/** A line that opens as a whole. Buttons in it still work on their own. */
export function Line({ name, open, chosen, faded, item, ref, children }: {
  /** What is read aloud for the line. */
  name: string;
  open?: () => void;
  chosen?: boolean;
  faded?: boolean;
  /** For moving it: what it is, and which one. */
  item?: { kind: string; id: string };
  ref?: Ref<HTMLLIElement>;
  children: ReactNode;
}) {
  return (
    <li
      ref={ref}
      className="ui-line"
      data-line=""
      data-item={item?.kind}
      data-id={item?.id}
      data-chosen={chosen || undefined}
      data-faded={faded || undefined}
      onClick={open && pass}
    >
      {open && (
        <button
          type="button"
          className="ui-line-open"
          aria-label={name}
          aria-expanded={chosen === undefined ? undefined : chosen}
          onClick={open}
        />
      )}
      {children}
    </li>
  );
}

/** One column of a line. Give it the same "from" as its column. */
export function Cell({ end, from, soft, children }: {
  end?: boolean;
  from?: Width;
  soft?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="ui-cell" data-end={end || undefined} data-from={from} data-soft={soft || undefined}>
      {children}
    </div>
  );
}

/** Numbers to compare. The first column names the line. */
export function Table({ label, head, rows }: {
  label: string;
  head: ReactNode[];
  rows: {
    id: string;
    cells: ReactNode[];
    chosen?: boolean;
    /** Makes the first cell a button. */
    choose?: () => void;
    /** What choosing does. */
    hint?: string;
  }[];
}) {
  return (
    <table className="ui-table" aria-label={label}>
      <thead>
        <tr>
          {head.map((cell, i) => (
            <th key={i} scope="col">
              {cell}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ id, cells: [name, ...rest], chosen, choose, hint }) => (
          <tr key={id} data-chosen={chosen || undefined}>
            <th scope="row">
              {choose ? (
                <button type="button" aria-pressed={!!chosen} title={hint} onClick={choose}>
                  {name}
                </button>
              ) : (
                name
              )}
            </th>
            {rest.map((cell, i) => (
              <td key={i}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Parts of one page. The arrow keys go from one to the next. */
export function Tabs<T extends string>({ label, value, tabs, onChange, children }: {
  label: string;
  value: T;
  tabs: { id: T; label: string }[];
  onChange: (value: T) => void;
  children: ReactNode;
}) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  // Not all of them fit in a narrow page.
  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [value]);
  return (
    <>
      <div
        ref={list}
        className="ui-tabs"
        role="tablist"
        aria-label={label}
        onKeyDown={(event) => {
          const at = tabs.findIndex((tab) => tab.id === value);
          const to = {
            ArrowLeft: (at - 1 + tabs.length) % tabs.length,
            ArrowRight: (at + 1) % tabs.length,
            Home: 0,
            End: tabs.length - 1,
          }[event.key];
          if (to === undefined) return;
          event.preventDefault();
          onChange(tabs[to].id);
          (event.currentTarget.children[to] as HTMLElement).focus();
        }}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${id}-${tab.id}`}
            aria-selected={tab.id === value}
            aria-controls={`${id}-panel`}
            tabIndex={tab.id === value ? 0 : -1}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${value}`}>
        {children}
      </div>
    </>
  );
}

/** One choice out of a few that changes what is shown. */
export function Segments<T extends string | number>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { id: T; label: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="ui-segments" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" aria-pressed={option.id === value} onClick={() => onChange(option.id)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The letter of an account or a project, in its colour. The name is next to it. */
export function Letter({ name, hue, large }: { name: string; hue: number; large?: boolean }) {
  return (
    <span
      className="ui-letter"
      data-large={large || undefined}
      style={{ "--hue": `var(--ui-hue-${hue})` } as CSSProperties}
      aria-hidden="true"
    >
      {[...name.trim()][0]?.toUpperCase()}
    </span>
  );
}

/** Says what will be here, and how to begin. */
export function Empty({ title, action, children }: { title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="ui-empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
