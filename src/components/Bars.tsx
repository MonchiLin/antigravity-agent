import { useState } from "react";
import type { Used } from "../backend";
import { add, all, dayOf, formats, none } from "../format";
import { useI18n } from "../i18n";
import { useShell } from "../shell";
import { Who } from "./account";

/** With more days than this the bars get too thin, so they are months. */
const MOST_DAYS = 92;

/** The top of the scale: 1, 2 or 5 with zeros behind it. */
function roundUp(value: number): number {
  const ten = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  return ([1, 2, 5].find((n) => n * ten >= value) ?? 10) * ten;
}

export const grouped = <K,>(used: Used[], key: (item: Used) => K) => {
  const groups = new Map<K, Used[]>();
  for (const item of used) {
    const id = key(item);
    const list = groups.get(id);
    if (list) list.push(item);
    else groups.set(id, [item]);
  }
  return groups;
};
export const sumOf = (used: Used[]) => {
  const sum = none();
  for (const item of used) add(sum, item);
  return sum;
};

/** The days or months the bars stand for, up to today. */
export function periods(range: number, oldest: number | undefined) {
  const today = dayOf(Date.now());
  const first = new Date(range ? today : Math.min(today, dayOf((oldest ?? Date.now() / 1000) * 1000)));
  if (range) first.setDate(first.getDate() - range + 1);
  const monthly = (today - first.getTime()) / 86_400_000 > MOST_DAYS;
  if (monthly) first.setDate(1);
  const list: number[] = [];
  for (const day = new Date(first); day.getTime() <= today; ) {
    list.push(day.getTime());
    if (monthly) day.setMonth(day.getMonth() + 1);
    else day.setDate(day.getDate() + 1);
  }
  return { list, monthly };
}

/** One bar for each day or month, in the colours of the accounts. */
export function Bars({
  view,
  small,
}: {
  view: { list: number[]; monthly: boolean; bars: Map<number, Used[]> };
  /** Without a title and the names of the accounts. */
  small?: boolean;
}) {
  const { t, language } = useI18n();
  const { accounts } = useShell();
  const { short, exact } = formats(language);
  const [pointed, setPointed] = useState<number | null>(null);
  const { list, monthly, bars } = view;
  const text = (time: number) =>
    new Date(time).toLocaleDateString(
      language,
      monthly ? { year: "numeric", month: "short" } : { month: "short", day: "numeric" },
    );
  const sums = list.map((time) => {
    const parts = grouped(bars.get(time) ?? [], (u) => u.accountId);
    return accounts
      .map((account) => ({ account, tokens: all(sumOf(parts.get(account.id) ?? [])) }))
      .filter(({ tokens }) => tokens > 0);
  });
  const totals = list.map((time) => all(sumOf(bars.get(time) ?? [])));
  const top = roundUp(Math.max(...totals));
  const shown = accounts.filter(({ id }) => sums.some((day) => day.some((p) => p.account.id === id)));
  const last = list.length - 1;
  return (
    <section>
      {!small && <h2>{t(monthly ? "perMonth" : "perDay")}</h2>}
      <div className={small ? "chart" : "chart tall"} onPointerLeave={() => setPointed(null)}>
        <div className="scale">
          <span>{short(top)}</span>
        </div>
        <div className="scale half">
          <span>{short(top / 2)}</span>
        </div>
        <ol>
          {list.map((time, i) => (
            <li
              key={time}
              // One stop for the whole chart; the arrow keys go from bar to bar.
              tabIndex={i === (pointed ?? last) ? 0 : -1}
              aria-label={`${text(time)}: ${exact(totals[i])}`}
              data-pointed={i === pointed || undefined}
              onPointerEnter={() => setPointed(i)}
              onFocus={() => setPointed(i)}
              onBlur={() => setPointed(null)}
              onKeyDown={(event) => {
                const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
                const next = step && event.currentTarget.parentElement?.children[i + step];
                if (next instanceof HTMLElement) next.focus();
              }}
            >
              {sums[i].map(({ account, tokens }) => (
                <span
                  key={account.id}
                  data-color={account.color}
                  style={{ height: `${(tokens / top) * 100}%` }}
                />
              ))}
            </li>
          ))}
        </ol>
        {pointed !== null && totals[pointed] !== undefined && (
          <div
            className="tip"
            style={
              pointed < list.length / 2
                ? { left: `${((pointed + 1) / list.length) * 100}%` }
                : { right: `${(1 - pointed / list.length) * 100}%` }
            }
          >
            <strong>{exact(totals[pointed])}</strong> {text(list[pointed])}
            {sums[pointed].map(({ account, tokens }) => (
              <div key={account.id} data-color={account.color}>
                <i className="dot" /> <b>{exact(tokens)}</b> {account.name}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="ends" aria-hidden="true">
        <span>{text(list[0])}</span>
        <span>{text(list[last])}</span>
      </div>
      {!small && shown.length > 1 && (
        <div className="legend">
          {shown.map((account) => (
            <Who key={account.id} account={account} />
          ))}
        </div>
      )}
    </section>
  );
}
