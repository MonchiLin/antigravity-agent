import { type CSSProperties, type KeyboardEvent, type ReactNode, useId, useState } from "react";

export type Level = "enough" | "low" | "least";

/** From 0 to 1. What is nearly used up has another colour, and its number always says
 * so, too. */
export const levelOf = (left: number): Level => (left < 0.1 ? "least" : left < 0.25 ? "low" : "enough");

const share = (part: number) => `${Math.min(1, Math.max(0, part)) * 100}%`;

/** How much is left, as a bar. The number belongs next to it. */
export function Meter({ name, left, text, faded }: {
  name: string;
  /** From 0 to 1, or nothing while it isn't known. */
  left: number | null;
  /** Read aloud instead of the percentage. */
  text?: string;
  /** Less important than another one next to it. */
  faded?: boolean;
}) {
  return (
    <span
      className="ui-meter"
      role="meter"
      aria-label={name}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={left === null ? 0 : Math.floor(left * 100)}
      aria-valuetext={text}
      data-level={left === null ? undefined : levelOf(left)}
      data-faded={faded || undefined}
    >
      {left !== null && left > 0 && <i style={{ width: share(left) }} />}
    </span>
  );
}

/** The same in the space of an icon. */
export function Ring({ name, part, level }: { name: string; part: number; level: Level }) {
  const around = 2 * Math.PI * 6;
  return (
    <svg className="ui-ring" viewBox="0 0 16 16" role="img" aria-label={name} data-level={level}>
      <circle cx="8" cy="8" r="6" />
      <circle cx="8" cy="8" r="6" strokeDasharray={`${Math.min(1, Math.max(0, part)) * around} ${around}`} />
    </svg>
  );
}

/** The last days in the space of a word. The last one is today. */
export function Spark({ name, values }: { name: string; values: number[] }) {
  const top = Math.max(...values, 1);
  return (
    <svg className="ui-spark" viewBox={`0 0 ${values.length * 5 - 2} 16`} style={{ width: values.length * 5 - 2, height: 16 }} role="img" aria-label={name}>
      {values.map((value, i) => {
        const high = value > 0 ? Math.max(1.5, (value / top) * 16) : 1;
        return <rect key={i} x={i * 5} y={16 - high} width="3" height={high} rx="1" data-last={i === values.length - 1 || undefined} />;
      })}
    </svg>
  );
}

/** Which of the values is looked at: with the pointer, or with the arrow keys. */
function useLook(count: number) {
  const [at, setAt] = useState<number | null>(null);
  const last = count - 1;
  // There can be fewer values than before.
  const now = at === null ? null : Math.min(at, last);
  return {
    at: now,
    look: setAt,
    keys: {
      onFocus: () => setAt(now ?? last),
      onBlur: () => setAt(null),
      onKeyDown: (event: KeyboardEvent) => {
        const from = now ?? last;
        const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        setAt(Math.min(last, Math.max(0, to)));
      },
    },
  };
}

export type Point = { at: number; left: number };

const WIDTH = 500;
const HEIGHT = 100;
const TOP = 6;

/** What was left over time, and what will be left if it goes on like this. */
export function Curve({ name, past, ahead = [], even = [], start, end, now, gap, ends, describe, onLook }: {
  name: string;
  past: Point[];
  ahead?: Point[];
  /** To compare with, behind the others. It can't be looked at. */
  even?: Point[];
  start: number;
  end: number;
  now: number;
  /** Without a value for longer than this the line stops. */
  gap?: number;
  /** Under the chart, at its start, at now and at its end. */
  ends: [ReactNode, ReactNode, ReactNode?];
  /** Read aloud for a point. */
  describe: (point: Point, forecast: boolean) => string;
  /** The point that is looked at, for a number elsewhere. Nothing is the present. */
  onLook?: (point: Point | null, forecast: boolean) => void;
}) {
  const id = useId();
  // Now is the last of the past and the first of what comes.
  const next = ahead.filter((point) => point.at > now);
  const all = [...past, ...next];
  const { at, look, keys } = useLook(all.length);
  if (all.length === 0) return null;
  const x = (time: number) => ((time - start) / (end - start)) * WIDTH;
  const y = (left: number) => TOP + (1 - left) * (HEIGHT - TOP);
  const place = (point: Point) => `${x(point.at).toFixed(1)} ${y(point.left).toFixed(1)}`;
  const parts: Point[][] = [];
  for (const point of past) {
    const before = parts.at(-1)?.at(-1);
    if (!before || (gap && point.at - before.at > gap)) parts.push([point]);
    else parts.at(-1)?.push(point);
  }
  const present = past.at(-1);
  const index = at ?? Math.max(0, past.length - 1);
  const shown = all[index];
  const isAhead = index >= past.length;
  const see = (to: number | null) => {
    look(to);
    onLook?.(to === null ? null : all[to], to !== null && to >= past.length);
  };
  return (
    <div className="ui-curve" data-level={levelOf(present?.left ?? 1)}>
      <div
        role="slider"
        tabIndex={0}
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={all.length - 1}
        aria-valuenow={index}
        aria-valuetext={describe(shown, isAhead)}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const time = start + ((event.clientX - box.left) / box.width) * (end - start);
          see(all.reduce((best, p, i) => (Math.abs(p.at - time) < Math.abs(all[best].at - time) ? i : best), 0));
        }}
        onPointerLeave={() => see(null)}
        onFocus={() => see(index)}
        onBlur={() => see(null)}
        onKeyDown={(event) => {
          const to = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: all.length - 1 }[event.key];
          if (to === undefined) return;
          keys.onKeyDown(event);
          see(Math.min(all.length - 1, Math.max(0, to)));
        }}
      >
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopOpacity="0.2" />
              <stop offset="1" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path className="ui-curve-grid" d={`M0 ${TOP}H${WIDTH}M0 ${y(0.5)}H${WIDTH}`} />
          <path className="ui-curve-base" d={`M0 ${HEIGHT}H${WIDTH}`} />
          {even.length > 1 && <path className="ui-curve-even" d={`M${even.map(place).join("L")}`} />}
          {parts.map((part) => (
            <path key={`area ${part[0].at}`} fill={`url(#${id})`} d={`M${x(part[0].at)} ${HEIGHT}L${part.map(place).join("L")}V${HEIGHT}Z`} />
          ))}
          {parts.map((part) => (
            // A lone point becomes a dot, because the line has round ends.
            <path key={part[0].at} className="ui-curve-past" d={`M${part.map(place).join("L")}h0`} />
          ))}
          {next.length > 0 && present && <path className="ui-curve-ahead" d={`M${[present, ...next].map(place).join("L")}`} />}
        </svg>
        <i className="ui-curve-line" style={{ left: share(x(shown.at) / WIDTH) }} />
        <i className="ui-curve-spot" style={{ left: share(x(shown.at) / WIDTH), top: share(y(shown.left) / HEIGHT) }} />
      </div>
      <p aria-hidden="true">
        <span>{ends[0]}</span>
        <span style={{ left: share((now - start) / (end - start)) }} data-now={ends[2] ? "" : undefined}>
          {ends[1]}
        </span>
        {ends[2] && <span>{ends[2]}</span>}
      </p>
    </div>
  );
}

export type Bar = {
  id: string;
  /** What it stands for, such as a day. */
  name: string;
  /** The hue "rest" stands for everything that has no colour of its own. */
  parts: { id: string; name: string; value: number; hue?: number | "rest" }[];
};

/** The top of the scale. Half of it has to be easy to read, too. */
const roundUp = (value: number) => {
  const ten = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  return ([1, 2, 3, 4, 5, 6, 8].find((n) => n * ten >= value) ?? 10) * ten;
};

/** One bar for each day or month. With more than one part, the parts are named below. */
export function Bars({ name, bars, format, exact = format }: {
  name: string;
  bars: Bar[];
  /** For the scale. */
  format: (value: number) => string;
  /** For what is looked at. */
  exact?: (value: number) => string;
}) {
  const { at, look, keys } = useLook(bars.length);
  if (bars.length === 0) return null;
  const totals = bars.map((bar) => bar.parts.reduce((sum, part) => sum + part.value, 0));
  const top = roundUp(Math.max(...totals));
  const index = at ?? bars.length - 1;
  const names = new Map(bars.flatMap((bar) => bar.parts.map((part) => [part.id, part])));
  const mixed = names.size > 1;
  const middle = (index + 0.5) / bars.length;
  return (
    <div className="ui-bars" data-mixed={mixed || undefined}>
      <div
        role="slider"
        tabIndex={0}
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={bars.length - 1}
        aria-valuenow={index}
        aria-valuetext={[
          `${bars[index].name}: ${exact(totals[index])}`,
          ...(mixed ? bars[index].parts.map((part) => `${part.name} ${exact(part.value)}`) : []),
        ].join(", ")}
        onPointerLeave={() => look(null)}
        {...keys}
      >
        <span className="ui-bars-scale" style={{ top: 0 }}>
          {format(top)}
        </span>
        <span className="ui-bars-scale" style={{ top: "50%" }}>
          {format(top / 2)}
        </span>
        <ol aria-hidden="true">
          {bars.map((bar, i) => (
            <li key={bar.id} data-at={i === at || undefined} data-last={(at === null && i === bars.length - 1) || undefined} onPointerEnter={() => look(i)}>
              {totals[i] > 0 && (
                // The whole bar has the height, so that parts and gaps can't add to it.
                <span style={{ height: share(totals[i] / top) }}>
                  {bar.parts.filter((part) => part.value > 0).map((part) => (
                    <i key={part.id} style={{ flexGrow: part.value, "--hue": mixed && part.hue !== undefined ? `var(--ui-chart-${part.hue})` : undefined } as CSSProperties} />
                  ))}
                </span>
              )}
            </li>
          ))}
        </ol>
        {at !== null && (
          <div className="ui-tip" aria-hidden="true" style={middle < 0.5 ? { left: share((at + 1) / bars.length) } : { right: share(1 - at / bars.length) }}>
            <strong>{exact(totals[at])}</strong> {bars[at].name}
            {mixed &&
              bars[at].parts.filter((part) => part.value > 0).map((part) => (
                <span key={part.id}>
                  <i style={{ "--hue": part.hue === undefined ? undefined : `var(--ui-chart-${part.hue})` } as CSSProperties} />
                  {part.name} <b>{exact(part.value)}</b>
                </span>
              ))}
          </div>
        )}
      </div>
      <p aria-hidden="true">
        <span>{bars[0].name}</span>
        {bars.length > 1 && <span>{bars[bars.length - 1].name}</span>}
      </p>
      {mixed && (
        <ul>
          {[...names.values()].map((part) => (
            <li key={part.id}>
              <i style={{ "--hue": part.hue === undefined ? undefined : `var(--ui-chart-${part.hue})` } as CSSProperties} />
              {part.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const STEPS = 4;

/** One square for each day and one column for each week. The first day has to be the
 * first of its week. */
export function HeatMap({ name, days, month, describe }: {
  name: string;
  days: { at: number; value: number }[];
  /** The name of the month of a day, above its first week. */
  month: (at: number) => string;
  /** Read aloud and shown for a day. */
  describe: (day: { at: number; value: number }) => string;
}) {
  const { at, look } = useLook(days.length);
  if (days.length === 0) return null;
  const weeks = Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => days.slice(i * 7, i * 7 + 7));
  // By rank, so one very busy day doesn't make all the others look the same.
  const ranks = days.map((day) => day.value).filter((value) => value > 0).sort((a, b) => a - b);
  const step = (value: number) => (value > 0 ? 1 + Math.floor((ranks.indexOf(value) / ranks.length) * STEPS) : 0);
  const index = at ?? days.length - 1;
  const move = (to: number) => look(Math.min(days.length - 1, Math.max(0, to)));
  return (
    <div className="ui-heat">
      <div
        role="slider"
        tabIndex={0}
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={days.length - 1}
        aria-valuenow={index}
        aria-valuetext={describe(days[index])}
        onPointerLeave={() => look(null)}
        onFocus={() => look(index)}
        onBlur={() => look(null)}
        onKeyDown={(event) => {
          const by = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1, Home: -Infinity, End: Infinity }[event.key];
          if (by === undefined) return;
          event.preventDefault();
          move(index + by);
        }}
      >
        {weeks.map((week, w) => {
          const title = month(week[0].at);
          const next = weeks[w + 2]?.[0];
          // A name needs the width of three weeks.
          const named = (w === 0 || title !== month(weeks[w - 1][0].at)) && next && month(next.at) === title;
          return (
            <div key={week[0].at} aria-hidden="true">
              <span>{named && title}</span>
              {week.map((day, d) => (
                <i key={day.at} data-step={step(day.value)} data-at={w * 7 + d === at || undefined} onPointerEnter={() => look(w * 7 + d)} />
              ))}
            </div>
          );
        })}
      </div>
      <p aria-hidden="true">{at === null ? name : describe(days[at])}</p>
    </div>
  );
}
