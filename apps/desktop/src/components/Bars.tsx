import { Bars as Chart } from "@antigravity-agent/ui";
import type { Used } from "../backend";
import { add, all, dayOf, formats, none } from "../format";
import { useI18n } from "../i18n";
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
export function Bars({ view }: { view: { list: number[]; monthly: boolean; bars: Map<number, Used[]> } }) {
  const { t, language } = useI18n();
  const { accounts } = useShell();
  const { short, exact } = formats(language);
  const { list, monthly, bars } = view;
  const name = (time: number) =>
    new Date(time).toLocaleDateString(
      language,
      monthly ? { year: "numeric", month: "short" } : { month: "short", day: "numeric" },
    );
  return (
    <Chart
      name={t(monthly ? "perMonth" : "perDay")}
      format={short}
      exact={exact}
      bars={list.map((time) => {
        const parts = grouped(bars.get(time) ?? [], (u) => accounts.find((a) => a.id === u.accountId)?.id ?? "");
        return {
          id: String(time),
          name: name(time),
          parts: [
            ...accounts.map(({ id, name, color }) => ({ id, name, hue: color })),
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
