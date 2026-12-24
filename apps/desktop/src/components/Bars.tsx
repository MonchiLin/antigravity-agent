import { Bars as Chart } from "@antigravity-agent/ui";
import type { Used } from "../backend";
import { add, all, dayOf, formats, none } from "../format";
import { useI18n } from "../i18n";
import { isOther, ownersOf } from "../owners";
import { useShell } from "../shell";

/** With more days than this the bars get too thin, so they are months. */
const MOST_DAYS = 92;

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

export type Step = "hour" | "day" | "month";
const HOUR = 3_600_000;

/** The start of the day some days later. Not every day has 24 hours. */
export const later = (day: number, days: number) => {
  const date = new Date(day);
  date.setDate(date.getDate() + days);
  return date.getTime();
};

/** The hours, days or months the bars stand for, from one day to another. */
export function periods(from: number, to: number) {
  const end = later(to, 1);
  const step: Step =
    from === to ? "hour" : Math.round((to - from) / (24 * HOUR)) > MOST_DAYS ? "month" : "day";
  const list: number[] = [];
  // The hours that are still to come would only be empty.
  if (step === "hour") for (let at = from; at < Math.min(end, Date.now()); at += HOUR) list.push(at);
  else {
    const day = new Date(from);
    if (step === "month") day.setDate(1);
    while (day.getTime() < end) {
      list.push(day.getTime());
      if (step === "month") day.setMonth(day.getMonth() + 1);
      else day.setDate(day.getDate() + 1);
    }
  }
  const place = (at: number) => {
    if (step === "hour") return from + Math.floor((at - from) / HOUR) * HOUR;
    const day = new Date(dayOf(at));
    if (step === "month") day.setDate(1);
    return day.getTime();
  };
  return { list, step, end, place };
}

/** One bar for each hour, day or month, in the colours of the accounts. */
export function Bars({ view }: { view: { list: number[]; step: Step; bars: Map<number, Used[]> } }) {
  const { t, language } = useI18n();
  const { accounts } = useShell();
  const { list, step, bars } = view;
  const seen = new Set([...bars.values()].flat().map((u) => u.accountId));
  const others = ownersOf([], t).filter(({ id }) => seen.has(id));
  const { short, exact } = formats(language);
  const name = (time: number) =>
    step === "hour"
      ? new Date(time).toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" })
      : new Date(time).toLocaleDateString(
          language,
          step === "month" ? { year: "numeric", month: "short" } : { month: "short", day: "numeric" },
        );
  return (
    <Chart
      name={t(({ hour: "perHour", day: "perDay", month: "perMonth" } as const)[step])}
      format={short}
      exact={exact}
      bars={list.map((time) => {
        const parts = grouped(bars.get(time) ?? [], (u) =>
          accounts.some((a) => a.id === u.accountId) ? u.accountId : isOther(u.accountId) ? (others.length > 1 ? "rest" : u.accountId) : "",
        );
        return {
          id: String(time),
          name: name(time),
          parts: [
            ...accounts.map(({ id, name, color }) => ({ id, name, hue: color })),
            // Several of them would need more colours than can be told apart. The table
            // below has each by itself.
            ...(others.length > 1 ? [{ id: "rest", name: t("otherPrograms"), hue: "rest" as const }] : others.map(({ id, name }) => ({ id, name, hue: "rest" as const }))),
            // Its tokens still count.
            { id: "", name: t("accountGone"), hue: undefined },
          ]
            .map((part) => ({ ...part, value: all(sumOf(parts.get(part.id) ?? [])) }))
            .filter(({ value }) => value > 0),
        };
      })}
    />
  );
}
