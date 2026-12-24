import { type Bar, Bars, Curve, HeatMap, levelOf, Meter, type Point, Ring, Spark } from "@antigravity-agent/ui";
import { useState } from "react";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = new Date(2026, 11, 23, 14).getTime();
const day = (at: number) => new Date(at).toLocaleDateString("en", { month: "short", day: "numeric" });
const hour = (at: number) => new Date(at).toLocaleString("en", { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const percent = (left: number) => `${Math.floor(left * 100)}%`;
const short = (value: number) => (value >= 1e6 ? `${value / 1e6}M` : value >= 1e3 ? `${value / 1e3}K` : `${value}`);
const exact = (value: number) => value.toLocaleString("en");
/** Always the same, so that two pictures can be compared. */
const some = (i: number) => (Math.sin(i * 12.9898) * 43758.5453) % 1;

export function Meters() {
  return (
    <>
      <div className="meters">
        {[1, 0.62, 0.249, 0.099, 0.004, 0].map((left) => (
          <p key={left}>
            <Meter name="Week" left={left} />
            <span>{percent(left)}</span>
          </p>
        ))}
        <p>
          <Meter name="Week" left={null} text="not known" />
          <span>–</span>
        </p>
        <p>
          <Meter name="5 hours" left={0.88} faded />
          <span>88%</span>
        </p>
      </div>
      <h3>In the space of an icon</h3>
      <div className="examples">
        {[1, 0.62, 0.18, 0.07, 0].map((left) => (
          <Ring key={left} name={`${percent(left)} left`} part={left} level={levelOf(left)} />
        ))}
        <Spark name="Tokens of the last 14 days" values={[2, 5, 0, 0, 8, 3, 6, 1, 0, 4, 9, 7, 2, 6]} />
        <Spark name="Tokens of the last 14 days" values={Array(14).fill(0)} />
      </div>
    </>
  );
}

/** Used during the day, not at night, and reset once. */
const week = (reset: number, from: number, to: number, before = 0.5): Point[] => {
  const used = (at: number) => (new Date(at).getHours() > 8 && new Date(at).getHours() < 23 ? 1 : 0);
  const list: Point[] = [];
  let left = before;
  let total = 0;
  for (let at = NOW - 7 * DAY; at <= NOW; at += 2 * HOUR) if (at >= reset) total += used(at);
  for (let at = NOW - 7 * DAY; at <= NOW; at += 2 * HOUR) {
    if (at >= reset && at - reset < 2 * HOUR) {
      list.push({ at: reset, left }, { at: reset + 1, left: from });
      left = from;
    }
    left -= at < reset ? used(at) * 0.012 : (used(at) * (from - to)) / total;
    list.push({ at: at + 2, left: Math.max(0, left) });
  }
  return list.with(-1, { at: NOW, left: to });
};

function Quota({ name, past, ahead, even, end, gap }: { name: string; past: Point[]; ahead?: Point[]; even?: Point[]; end: number; gap?: number }) {
  const [seen, setSeen] = useState<{ point: Point; forecast: boolean } | null>(null);
  const shown = seen?.point ?? past.at(-1);
  return (
    <div>
      <p className="figure">
        <strong>{shown && percent(shown.left)}</strong>
        {seen ? `${seen.forecast ? "expected" : "was left"}, ${hour(seen.point.at)}` : name}
      </p>
      <Curve
        name={name}
        past={past}
        ahead={ahead}
        even={even}
        start={NOW - 7 * DAY}
        end={end}
        now={NOW}
        gap={gap}
        ends={end > NOW ? ["7 days ago", "now", "in 4 days"] : ["7 days ago", "now"]}
        describe={(point, forecast) => `${hour(point.at)}: ${percent(point.left)} ${forecast ? "expected" : "left"}`}
        onLook={(point, forecast) => setSeen(point && { point, forecast })}
      />
    </div>
  );
}

const ACCOUNTS = ["Work", "个人", "Open source", "客戶", "Test", "運維"];
const bars = (days: number, accounts: number): Bar[] =>
  Array.from({ length: days }, (_, i) => ({
    id: `${i}`,
    name: day(NOW - (days - 1 - i) * DAY),
    parts: ACCOUNTS.slice(0, accounts).map((name, k) => ({ id: name, name, hue: k, value: (i + k) % 6 === 5 ? 0 : Math.round(Math.abs(some(i * 7 + k)) * 1_400_000) })),
  }));

export function Charts() {
  const monday = NOW - 14 * HOUR - 2 * DAY - 25 * 7 * DAY;
  const later = (left: number, perDay: number, reset: number): Point[] => {
    const empty = NOW + (left / perDay) * DAY;
    const list = empty < reset ? [{ at: empty, left: 0 }, { at: reset, left: 0 }] : [{ at: reset, left: left - ((reset - NOW) / DAY) * perDay }];
    const end = NOW + 4 * DAY;
    return [...list, { at: reset + 1, left: 1 }, { at: end, left: 1 - ((end - reset) / DAY) * perDay }];
  };
  return (
    <>
      <div className="fields">
        <Quota name="left this week" past={week(NOW - 3 * DAY, 1, 0.62)} ahead={later(0.62, 0.1, NOW + 3.5 * DAY)} even={[{ at: NOW - 3.5 * DAY, left: 1 }, { at: NOW + 3.5 * DAY, left: 0 }]} end={NOW + 4 * DAY} />
        <Quota name="left this week" past={week(NOW - 4.5 * DAY, 1, 0.18)} ahead={later(0.18, 0.21, NOW + 2.5 * DAY)} end={NOW + 4 * DAY} />
        <Quota name="the app wasn't running for a while" past={week(NOW - 6 * DAY, 1, 0.07).filter((p) => p.at < NOW - 4 * DAY || p.at > NOW - 2 * DAY)} end={NOW} gap={6 * HOUR} />
        <Quota name="checked only once" past={[{ at: NOW, left: 0.95 }]} end={NOW} />
      </div>
      <h3>Tokens a day, one account</h3>
      <Bars name="Tokens a day" bars={bars(14, 1)} format={short} exact={exact} />
      <h3>Tokens a day, all accounts</h3>
      <Bars name="Tokens a day" bars={bars(30, 6)} format={short} exact={exact} />
      <h3>Half a year</h3>
      <HeatMap
        name="112 days with tokens"
        days={Array.from({ length: 25 * 7 + 3 }, (_, i) => ({ at: monday + i * DAY + 12 * HOUR, value: i % 7 > 4 || i % 11 === 3 ? 0 : Math.round(Math.abs(some(i)) * 900_000) }))}
        month={(at) => new Date(at).toLocaleDateString("en", { month: "short" })}
        describe={({ at, value }) => `${day(at)}: ${exact(value)} tokens`}
      />
    </>
  );
}
